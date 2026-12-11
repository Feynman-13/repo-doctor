'use strict';

const { collectContext } = require('./lib/collect');
const { CHECKS, runChecks } = require('./lib/checks');
const { scoreCheckResults } = require('./lib/score');
const {
  renderTerminal,
  renderMarkdown,
  renderHtml,
  renderBadge
} = require('./lib/report');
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
  planFixes,
  applyFixes,
  analyze
};
