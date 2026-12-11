'use strict';

/**
 * RepoDoctor fix planner / applier.
 * CommonJS, zero dependencies. Never overwrites an existing file.
 */

const fs = require('fs');
const path = require('path');

// Template name (upper-cased) -> destination path relative to the target dir.
const TEMPLATE_PATHS = {
  LICENSE: 'LICENSE',
  CONTRIBUTING: 'CONTRIBUTING.md',
  SECURITY: 'SECURITY.md',
  CHANGELOG: 'CHANGELOG.md',
  CODE_OF_CONDUCT: 'CODE_OF_CONDUCT.md',
  EDITORCONFIG: '.editorconfig',
  DEPENDABOT: '.github/dependabot.yml',
  CI_NODE: '.github/workflows/ci.yml'
};

// Fallback when a check has no explicit fix.template but has a known id.
const ID_TEMPLATES = {
  license: 'LICENSE',
  contributing: 'CONTRIBUTING',
  code_of_conduct: 'CODE_OF_CONDUCT',
  security_policy: 'SECURITY',
  changelog: 'CHANGELOG',
  dependabot: 'DEPENDABOT',
  ci_workflow: 'CI_NODE',
  editorconfig: 'EDITORCONFIG'
};

const TEMPLATES_DIR = path.join(__dirname, '..', 'templates');

/**
 * Recursively collect relative file paths under `dir` into `out`.
 * .git and node_modules are ignored. Both the exact path and a lower-cased
 * copy are stored so case-insensitive filesystems are handled correctly.
 */
function collectExisting(dir, base, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    return out;
  }
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const abs = path.join(dir, entry.name);
    const rel = base ? base + '/' + entry.name : entry.name;
    if (entry.isDirectory()) {
      collectExisting(abs, rel, out);
    } else if (entry.isFile()) {
      out.add(rel);
      out.add(rel.toLowerCase());
    }
  }
  return out;
}

function normalizeTemplateName(raw) {
  let name = String(raw == null ? '' : raw).trim();
  if (!name) return '';
  name = name.replace(/\.tpl$/i, '');
  name = name.replace(/^.*[\\/]/, '');
  return name.toUpperCase();
}

function applyPlaceholders(text, report) {
  const meta = (report && report.meta) || {};
  const repoName = meta.name || meta.repo || '';
  const values = {
    YEAR: String(new Date().getFullYear()),
    OWNER: meta.owner || 'OWNER',
    REPO: repoName || 'REPO',
    NAME: repoName || 'REPO'
  };
  let out = String(text == null ? '' : text);
  Object.keys(values).forEach(function (key) {
    out = out.split('{{' + key + '}}').join(values[key]);
  });
  // Strip unresolved placeholders, but keep GitHub Actions `${{ ... }}` expressions.
  // The negative look-behind prevents `${{ matrix.node-version }}` from being mangled.
  out = out.replace(/(?<!\$)\{\{[^{}]+\}\}/g, '');
  return out;
}

function renderTemplate(templateName, report) {
  const file = path.join(TEMPLATES_DIR, templateName + '.tpl');
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    return null;
  }
  return applyPlaceholders(raw, report);
}

/**
 * planFixes(report, { targetDir }) -> [{ id, path, content, baseDir }]
 * A file that already exists in targetDir is never planned.
 */
function planFixes(report, options) {
  const opts = options || {};
  const targetDir = path.resolve(opts.targetDir || process.cwd());
  const existing = collectExisting(targetDir, '', new Set());
  const plans = [];
  const seen = new Set();
  const checks = (report && Array.isArray(report.checks)) ? report.checks : [];

  for (const check of checks) {
    if (!check) continue;
    const rawTemplate = check.fix && check.fix.template;
    const name = normalizeTemplateName(rawTemplate || ID_TEMPLATES[check.id]);
    if (!name) continue;
    const relPath = TEMPLATE_PATHS[name];
    if (!relPath || seen.has(relPath)) continue;
    if (existing.has(relPath) || existing.has(relPath.toLowerCase()) ||
        fs.existsSync(path.join(targetDir, relPath))) {
      continue;
    }
    const content = renderTemplate(name, report);
    if (content == null) continue;
    seen.add(relPath);
    plans.push({ id: check.id, path: relPath, content: content, baseDir: targetDir });
  }
  return plans;
}

/**
 * applyFixes(plans, { dryRun }) -> { created:[], skipped:[], errors:[] }
 * Uses flag 'wx' so an existing file is never overwritten.
 */
function applyFixes(plans, options) {
  const opts = options || {};
  const dryRun = opts.dryRun === true;
  const result = { created: [], skipped: [], errors: [] };

  for (const plan of (Array.isArray(plans) ? plans : [])) {
    if (!plan || !plan.path) continue;
    const rel = String(plan.path);
    const base = plan.baseDir ? path.resolve(plan.baseDir) : process.cwd();
    const target = path.isAbsolute(rel) ? rel : path.join(base, rel);

    if (fs.existsSync(target)) {
      result.skipped.push(rel);
      continue;
    }
    if (dryRun) {
      result.created.push(rel);
      continue;
    }
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, plan.content == null ? '' : plan.content, { flag: 'wx' });
      result.created.push(rel);
    } catch (err) {
      if (err && err.code === 'EEXIST') {
        result.skipped.push(rel);
      } else {
        result.errors.push({ path: rel, error: err && err.message ? err.message : String(err) });
      }
    }
  }
  return result;
}

module.exports = { planFixes, applyFixes };
