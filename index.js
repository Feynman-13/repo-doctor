'use strict';

const { collectContext } = require('./lib/collect');
const { CHECKS, runChecks } = require('./lib/checks');
const { scoreCheckResults } = require('./lib/score');
const reportModule = require('./lib/report');
const {
  renderTerminal,
  renderMarkdown,
  renderHtml,
  renderBadge
} = reportModule;
// Baseline comparison is developed in parallel; keep the core API loadable
// even before lib/diff.js and the diff renderers land.
const renderDiffMarkdown = reportModule.renderDiffMarkdown;
const renderDiffTerminal = reportModule.renderDiffTerminal;
let diffReports = null;
try {
  ({ diffReports } = require('./lib/diff'));
} catch (_) {
  // Baseline comparison is unavailable until lib/diff.js is present.
}
const { planFixes, applyFixes } = require('./lib/fixer');

/**
 * Collect, check and score a repository in one call.
 * @param {object} options Options forwarded to collectContext ({ path, repo, token, maxFiles })
 * @returns {Promise<{ctx: object, report: object}>}
 */
async function analyze(options) {
  const ctx = await collectContext(options);
  const results = runChecks(ctx);
  const report = scoreCheckResults(results, ctx);
  return { ctx, report };
}

module.exports = {
  collectContext,
  runChecks,
  scoreCheckResults,
  CHECKS,
  renderTerminal,
  renderMarkdown,
  renderHtml,
  renderBadge,
  diffReports,
  renderDiffMarkdown,
  renderDiffTerminal,
  planFixes,
  applyFixes,
  analyze
};
