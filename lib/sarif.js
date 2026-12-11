'use strict';

// SARIF 2.1.0 renderer for RepoDoctor checkup reports.
// Pure module: report + meta in, plain object out. Only dependency is Node's
// built-in `crypto`, used for stable per-check fingerprints.

const crypto = require('crypto');

const SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json';
const INFORMATION_URI = 'https://github.com/Feynman-13/repo-doctor';
const HELP_URI = 'https://github.com/Feynman-13/repo-doctor#checks';

const LEVELS = {
  fail: 'error',
  warn: 'warning',
  pass: 'none',
  skip: 'none',
  info: 'none'
};

function str(value) {
  return value === undefined || value === null ? '' : String(value);
}

function fingerprint(repo, id) {
  return crypto.createHash('sha256').update(`${str(repo)}|${str(id)}`).digest('hex');
}

function driverVersion(meta) {
  if (str(meta.version).trim()) return str(meta.version).trim();
  try {
    return str(require('../package.json').version) || '0.0.0';
  } catch (_) {
    return '0.0.0';
  }
}

function levelFor(status) {
  const key = str(status).toLowerCase();
  return Object.prototype.hasOwnProperty.call(LEVELS, key) ? LEVELS[key] : 'none';
}

/**
 * Render a RepoDoctor JSON report as a SARIF 2.1.0 log object.
 * @param {object} report A scoreCheckResults() report (score + checks array).
 * @param {object} [meta] Optional metadata; defaults to {}.
 * @returns {object} Plain SARIF log object (not a JSON string).
 */
function renderSarif(report, meta) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    throw new Error('renderSarif: report must be an object with a checks array and a score');
  }
  if (!Array.isArray(report.checks)) {
    throw new Error('renderSarif: report.checks must be an array');
  }
  if (report.score === undefined || report.score === null) {
    throw new Error('renderSarif: report.score is required');
  }

  const m = meta && typeof meta === 'object' ? meta : {};
  const checks = report.checks;
  const repo = str(m.repo);

  const rules = checks.map((entry) => {
    const check = entry && typeof entry === 'object' ? entry : {};
    const id = str(check.id);
    const title = str(check.title) || id;
    return {
      id,
      name: title,
      shortDescription: { text: title },
      fullDescription: { text: str(check.detail) },
      helpUri: HELP_URI
    };
  });

  const partialFingerprints = {};
  const results = checks.map((entry) => {
    const check = entry && typeof entry === 'object' ? entry : {};
    const id = str(check.id);
    const title = str(check.title) || id;
    const detail = str(check.detail);
    partialFingerprints[id] = fingerprint(repo, id);
    const message = title && detail ? `${title}: ${detail}` : (title || detail || 'RepoDoctor check');
    return {
      ruleId: id,
      level: levelFor(check.status),
      message: { text: message },
      partialFingerprints: { [id]: fingerprint(repo, id) },
      properties: {
        score: report.score,
        grade: report.grade,
        category: check.category,
        status: check.status,
        weight: check.weight
      }
    };
  });

  const runProperties = {
    score: report.score,
    grade: report.grade,
    generatedAt: str(m.generatedAt) || str(report.meta && report.meta.generatedAt) || null,
    repo,
    partialFingerprints
  };

  return {
    $schema: SCHEMA,
    version: '2.1.0',
    runs: [{
      tool: {
        driver: {
          name: 'RepoDoctor',
          version: driverVersion(m),
          informationUri: INFORMATION_URI,
          rules
        }
      },
      results,
      properties: runProperties
    }]
  };
}

module.exports = { renderSarif };
