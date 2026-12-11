#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { loadConfig, applyConfig } = require('../lib/config');

const VERSION = (() => {
  try {
    return JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')
    ).version;
  } catch (_) {
    return '1.0.0';
  }
})();

const HELP = [
  'Usage: repodoctor [path|owner/repo] [options]',
  '',
  'Give a repository an honest 0-100 health report with concrete fixes.',
  'Default target is the current directory (.).',
  '',
  'Options:',
  '  -o, --html <file>       Write a self-contained HTML report',
  '  -m, --markdown <file>   Write a README-ready Markdown report',
  '  -j, --json <file>       Write the full report as JSON',
  '  -b, --badge <file>      Write a flat SVG grade badge',
  '  --sarif <file>          Write results as SARIF 2.1.0 for code scanning',
  '  --baseline <file.json>  Compare against a previously saved JSON report',
  '  --diff-markdown <file>  Write the baseline comparison as Markdown',
  '  --diff-json <file>      Write the baseline comparison as JSON',
  '  --print-diff            Print the terminal diff (with --quiet, print only it)',
  '  --fix <dir>             Apply file templates from fix plans in <dir>',
  '  --fix-dry-run           Preview fixes for the local target (implies --fix .)',
  '  --fail-under N          Exit 1 when the score is below N',
  '  --fail-delta N          Exit 1 when the score improvement is below N',
  '  --config <file>         Load JSON config for local checks',
  '  --category a,b          Score/show only these categories (docs,automation,',
  '                          testing,dependencies,security,activity,hygiene)',
  '  --token T               GitHub token for API calls (never printed)',
  '  --no-color              Disable ANSI colors in terminal output',
  '  --quiet                 Do not print the terminal report',
  '  -h, --help              Show this help and exit',
  '  -v, --version           Print the version and exit',
  '',
  'Exit codes: 0 success, 1 score below --fail-under or delta below',
  '           --fail-delta, 2 fatal error.',
  `RepoDoctor ${VERSION} — https://github.com/Feynman-13/repo-doctor`
].join('\n');

const VALUE_FLAGS = new Map([
  ['-o', 'html'], ['--html', 'html'],
  ['-m', 'markdown'], ['--markdown', 'markdown'],
  ['-j', 'json'], ['--json', 'json'],
  ['-b', 'badge'], ['--badge', 'badge'],
  ['--sarif', 'sarif'],
  ['--baseline', 'baseline'],
  ['--diff-markdown', 'diffMarkdown'], ['--diff-json', 'diffJson'],
  ['--fix', 'fix'], ['--config', 'config'],
  ['--fail-under', 'failUnder'], ['--fail-delta', 'failDelta'],
  ['--category', 'categories'], ['--token', 'token']
]);

const BOOL_FLAGS = new Map([
  ['--print-diff', 'printDiff'],
  ['--fix-dry-run', 'fixDryRun'],
  ['--no-color', 'noColor'],
  ['--quiet', 'quiet'],
  ['-h', 'help'], ['--help', 'help'],
  ['-v', 'version'], ['--version', 'version']
]);

let activeToken = null;

function safeMessage(value) {
  let text = value instanceof Error ? String(value.message || value) : String(value);
  if (activeToken) text = text.split(activeToken).join('[REDACTED]');
  return text;
}

function parseArgs(argv) {
  const opts = {
    target: '.',
    html: null,
    markdown: null,
    json: null,
    badge: null,
    sarif: null,
    baseline: null,
    diffMarkdown: null,
    diffJson: null,
    printDiff: false,
    fix: null,
    fixDryRun: false,
    config: null,
    failUnder: null,
    failDelta: null,
    categories: null,
    token: null,
    noColor: false,
    quiet: false,
    help: false,
    version: false
  };
  const categories = [];
  const provided = new Set();
  opts.provided = provided;

  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    const eq = raw.indexOf('=');
    const flag = eq === -1 ? raw : raw.slice(0, eq);
    const inline = eq === -1 ? null : raw.slice(eq + 1);

    if (VALUE_FLAGS.has(flag)) {
      let value = inline;
      if (value === null) {
        const next = argv[i + 1];
        if (next === undefined || (next.startsWith('-') && (VALUE_FLAGS.has(next) || BOOL_FLAGS.has(next)))) {
          throw new Error(`Missing value for ${flag}`);
        }
        value = next;
        i += 1;
      }
      if (value === '') throw new Error(`Missing value for ${flag}`);
      const key = VALUE_FLAGS.get(flag);
      provided.add(key);
      if (key === 'categories') {
        for (const part of value.split(',')) {
          const category = part.trim().toLowerCase();
          if (category) categories.push(category);
        }
      } else if (key === 'failUnder' || key === 'failDelta') {
        const number = Number(value);
        const flag = key === 'failUnder' ? '--fail-under' : '--fail-delta';
        if (!Number.isFinite(number)) throw new Error(`Invalid ${flag} value: ${value}`);
        opts[key] = number;
      } else {
        opts[key] = value;
      }
      continue;
    }

    if (BOOL_FLAGS.has(flag)) {
      if (inline !== null) throw new Error(`Option ${flag} does not take a value`);
      const key = BOOL_FLAGS.get(flag);
      opts[key] = true;
      provided.add(key);
      continue;
    }

    if (raw.startsWith('-') && raw !== '-') {
      throw new Error(`Unknown option: ${flag}`);
    }

    if (!provided.has('target')) {
      opts.target = raw;
      provided.add('target');
    } else {
      throw new Error(`Unexpected argument: ${raw}`);
    }
  }

  opts.categories = categories.length ? categories : null;
  return opts;
}

/**
 * GitHub Action inputs arrive as INPUT_* environment variables. Explicit CLI
 * flags always win; only unset options are filled from the environment.
 */
function applyActionEnv(opts) {
  const env = process.env;
  const provided = opts.provided || new Set();
  // GitHub Actions preserves hyphens in INPUT_* names, but many callers use
  // the underscored spelling. Accept both (preferring the exact name).
  const value = (name) => {
    const names = [name];
    const prefix = 'INPUT_';
    if (name.startsWith(prefix)) {
      // Only the input name after INPUT_ is hyphenated/underscored — never
      // the INPUT_ prefix itself (INPUT_DIFF_MARKDOWN -> INPUT_DIFF-MARKDOWN).
      const rest = name.slice(prefix.length);
      names.push(prefix + rest.replace(/_/g, '-'));
      names.push(prefix + rest.replace(/-/g, '_'));
    } else {
      if (name.includes('-')) names.push(name.replace(/-/g, '_'));
      if (name.includes('_')) names.push(name.replace(/_/g, '-'));
    }
    for (const candidate of names) {
      const raw = env[candidate];
      if (raw !== undefined) return String(raw).trim();
    }
    return null;
  };
  const inAction = env.GITHUB_ACTIONS === 'true';

  if (!provided.has('target')) {
    const repo = value('INPUT_REPO');
    const localPath = value('INPUT_PATH');
    if (repo) opts.target = repo;
    else if (localPath) opts.target = localPath;
  }
  if (!opts.token) {
    const token = value('INPUT_TOKEN');
    if (token) opts.token = token;
  }
  if (!provided.has('html')) {
    const html = value('INPUT_HTML');
    if (html) opts.html = html;
    else if (html === null && inAction) opts.html = 'repodoctor.html';
  }
  if (!provided.has('markdown')) {
    const markdown = value('INPUT_MARKDOWN');
    if (markdown) opts.markdown = markdown;
  }
  if (!provided.has('badge')) {
    const badge = value('INPUT_BADGE');
    if (badge) opts.badge = badge;
  }
  if (!provided.has('sarif')) {
    const sarif = value('INPUT_SARIF');
    if (sarif) opts.sarif = sarif;
  }
  if (!provided.has('baseline')) {
    const baseline = value('INPUT_BASELINE');
    if (baseline) opts.baseline = baseline;
  }
  if (!provided.has('diffMarkdown')) {
    const diffMarkdown = value('INPUT_DIFF_MARKDOWN');
    if (diffMarkdown) opts.diffMarkdown = diffMarkdown;
  }
  if (!provided.has('diffJson')) {
    const diffJson = value('INPUT_DIFF_JSON');
    if (diffJson) opts.diffJson = diffJson;
  }
  if (opts.failUnder === null && !provided.has('failUnder')) {
    const failUnder = value('INPUT_FAIL_UNDER');
    if (failUnder !== null) {
      const number = Number(failUnder);
      if (Number.isFinite(number) && number > 0) opts.failUnder = number;
    }
  }
  if (opts.failDelta === null && !provided.has('failDelta')) {
    const failDelta = value('INPUT_FAIL_DELTA');
    if (failDelta !== null) {
      const number = Number(failDelta);
      // 0 is the action default and means "no threshold", just like fail-under.
      if (Number.isFinite(number) && number > 0) opts.failDelta = number;
    }
  }
  if (!provided.has('fix')) {
    const fix = value('INPUT_FIX');
    if (fix) opts.fix = fix;
  }
  if (!provided.has('config')) {
    const config = value('INPUT_CONFIG');
    if (config) opts.config = config;
  }
  return opts;
}

function writeActionSummary(report, meta, diff, api) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (!file) return;
  const chunks = [
    `## RepoDoctor checkup — ${report.grade} (${report.score}/100)\n\n`,
    api.renderMarkdown(report, meta),
    '\n'
  ];
  if (diff && typeof api.renderDiffMarkdown === 'function') {
    chunks.push('\n### Baseline comparison\n\n', api.renderDiffMarkdown(diff, meta), '\n');
  }
  try {
    fs.appendFileSync(file, chunks.join(''), 'utf8');
  } catch (err) {
    process.stderr.write(`repodoctor: could not write GITHUB_STEP_SUMMARY: ${safeMessage(err)}\n`);
    process.exitCode = 2;
  }
}

function outputList(value) {
  if (Array.isArray(value)) return value.map(label).join(',');
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return String(value.length || 0);
  return String(value);
}

function writeActionOutputs(report, opts, diff) {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  const lines = [
    `score=${report.score}`,
    `grade=${report.grade}`,
    `report=${opts.html || opts.markdown || opts.json || ''}`
  ];
  if (diff) {
    lines.push(`delta=${diff.delta === undefined || diff.delta === null ? '' : diff.delta}`);
    lines.push(`fixed=${outputList(diff.fixed)}`);
    lines.push(`broken=${outputList(diff.broken)}`);
  }
  try {
    fs.appendFileSync(file, `${lines.join('\n')}\n`, 'utf8');
  } catch (err) {
    process.stderr.write(`repodoctor: could not write GITHUB_OUTPUT: ${safeMessage(err)}\n`);
    process.exitCode = 2;
  }
}

function resolveTarget(target) {
  const value = String(target).trim();
  const url = value.match(/^https?:\/\/(?:www\.)?github\.com\/([^/?#]+)\/([^/?#]+)/i);
  if (url) {
    const owner = url[1];
    const repo = url[2].replace(/\.git$/i, '');
    return { repo: `${owner}/${repo}` };
  }
  if (/^[\w.-]+\/[\w.-]+$/.test(value) && !value.startsWith('.') && !fs.existsSync(value)) {
    return { repo: value.replace(/\.git$/i, '') };
  }
  return { path: path.resolve(value) };
}

function writeOutput(file, content) {
  const full = path.resolve(file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function label(item) {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') return String(item.path || item.id || item.file || JSON.stringify(item));
  return String(item);
}

function loadBaseline(file) {
  const full = path.resolve(file);
  let text;
  try {
    text = fs.readFileSync(full, 'utf8');
  } catch (err) {
    throw new Error(`Cannot read baseline file ${file}: ${safeMessage(err)}`);
  }
  let report;
  try {
    report = JSON.parse(text);
  } catch (err) {
    throw new Error(`Invalid JSON in baseline file ${file}: ${safeMessage(err)}`);
  }
  if (!report || typeof report !== 'object' || typeof report.score !== 'number' || !Array.isArray(report.checks)) {
    throw new Error(`Baseline file ${file} is not a RepoDoctor JSON report`);
  }
  return report;
}

function diffApi(api, name) {
  if (typeof api[name] !== 'function') {
    throw new Error(`${name} is unavailable — lib/diff.js and lib/report.js must export the diff API`);
  }
  return api[name];
}

// --- init ----------------------------------------------------------------

const INIT_WORKFLOW_REL = '.github/workflows/repodoctor.yml';
const INIT_README_REL = 'README.md';
const INIT_BADGE_URL = 'https://github.com/Feynman-13/repo-doctor/releases/latest';
const INIT_BADGE_LINE = `[![RepoDoctor](https://img.shields.io/badge/RepoDoctor-healthy-brightgreen)](${INIT_BADGE_URL})`;
const INIT_CHECKUP_LINE = 'Checkup: `npx repodoctor@latest .`';

function parseInitArgs(argv) {
  let force = false;
  for (const raw of argv) {
    if (raw === '--force') {
      force = true;
      continue;
    }
    throw new Error(`init accepts only --force; unexpected argument: ${raw}`);
  }
  return { force };
}

function buildInitWorkflow(includeBaseline) {
  const lines = [
    'name: RepoDoctor',
    '',
    'on:',
    '  push:',
    '    branches: [main, master]',
    '  pull_request:',
    '    branches: [main, master]',
    '',
    'permissions:',
    '  contents: read',
    '',
    'jobs:',
    '  checkup:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - name: Check out source',
    '        uses: actions/checkout@v4',
    '',
    '      - name: Set up Node.js',
    '        uses: actions/setup-node@v4',
    '        with:',
    "          node-version: '22'",
    '',
    '      - name: Run RepoDoctor checkup',
    '        run: npx repodoctor@latest . -o docs/repodoctor-report.html -j docs/repodoctor-report.json -m docs/repodoctor-report.md --no-color'
  ];
  if (includeBaseline) {
    lines.push(
      '',
      '      - name: Compare against baseline',
      '        run: npx repodoctor@latest . --baseline docs/baseline.json --no-color'
    );
  }
  lines.push(
    '',
    '      - name: Upload checkup artifacts',
    '        uses: actions/upload-artifact@v4',
    '        with:',
    '          name: repodoctor-report',
    '          path: |',
    '            docs/repodoctor-report.html',
    '            docs/repodoctor-report.json',
    '            docs/repodoctor-report.md',
    '          if-no-files-found: warn'
  );
  return `${lines.join('\n')}\n`;
}

function hasInitBadge(readme) {
  if (readme.includes(INIT_CHECKUP_LINE)) return true;
  // A static shields.io badge already linking to the latest release counts.
  return /!\[[^\]]*\]\(https:\/\/img\.shields\.io\/[^)]*\)\]\([^)]*releases\/latest\)/i.test(readme);
}

function addInitBadge(readme) {
  const nl = readme.includes('\r\n') ? '\r\n' : '\n';
  const lines = readme.split(nl);
  let heading = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\uFEFF?\s{0,3}#{1,6}\s+\S/.test(lines[i])) {
      heading = i;
      break;
    }
  }
  const block = ['', INIT_BADGE_LINE, '', INIT_CHECKUP_LINE];
  if (heading === -1) return `${block.concat(lines).join(nl)}\n`;
  const out = lines.slice(0, heading + 1).concat(block, lines.slice(heading + 1));
  return out.join(nl);
}

function runInit(argv) {
  const opts = parseInitArgs(argv);
  const cwd = process.cwd();
  const workflowPath = path.join(cwd, INIT_WORKFLOW_REL);
  const readmePath = path.join(cwd, INIT_README_REL);
  const baselinePath = path.join(cwd, 'docs', 'baseline.json');

  // The baseline step is emitted at bootstrap time only when no baseline exists.
  const workflow = buildInitWorkflow(!fs.existsSync(baselinePath));
  if (!opts.force && fs.existsSync(workflowPath)) {
    process.stdout.write(`Skipped existing ${INIT_WORKFLOW_REL} (use --force to overwrite).\n`);
  } else {
    fs.mkdirSync(path.dirname(workflowPath), { recursive: true });
    fs.writeFileSync(workflowPath, workflow, 'utf8');
    process.stdout.write(`Created ${INIT_WORKFLOW_REL}\n`);
  }

  const readme = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, 'utf8') : '';
  if (!hasInitBadge(readme)) {
    const updated = addInitBadge(readme);
    fs.writeFileSync(readmePath, updated, 'utf8');
    process.stdout.write(readme ? `Updated ${INIT_README_REL}\n` : `Created ${INIT_README_REL}\n`);
  }
  // An existing badge block is preserved as-is (also under --force): never duplicate it.

  process.stdout.write('RepoDoctor initialized.\n');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length && args[0] === 'init') {
    runInit(args.slice(1));
    return;
  }
  const opts = applyActionEnv(parseArgs(args));
  activeToken = opts.token;

  if (opts.help) {
    process.stdout.write(`${HELP}\n`);
    return;
  }
  if (opts.version) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }

  const api = require('../index');
  let ctx;
  try {
    ctx = await api.collectContext(Object.assign({}, resolveTarget(opts.target), {
      token: opts.token || undefined
    }));
  } catch (err) {
    throw new Error(`Failed to collect ${opts.target}: ${safeMessage(err)}`);
  }

  const allResults = api.runChecks(ctx);
  let results = allResults;
  // Configuration is a workspace-only feature: GitHub API mode keeps the
  // global defaults even when the remote repository carries a config file.
  let config = null;
  if (ctx && ctx.source === 'local') {
    const localDir = ctx.path || resolveTarget(opts.target).path;
    if (localDir) {
      config = loadConfig(localDir, opts.config ? path.resolve(opts.config) : null);
      results = applyConfig(results, config);
    }
  }
  if (opts.categories) {
    const selected = new Set(opts.categories);
    results = results.filter((result) => selected.has(String(result.category).toLowerCase()));
    if (!results.length) {
      throw new Error(`No checks matched category: ${opts.categories.join(', ')}`);
    }
  }
  if (config) {
    const provided = opts.provided || new Set();
    if (!provided.has('failUnder') && opts.failUnder === null && config.failUnder > 0) {
      opts.failUnder = config.failUnder;
    }
    if (!provided.has('failDelta') && opts.failDelta === null && config.failDelta > 0) {
      opts.failDelta = config.failDelta;
    }
  }
  const report = api.scoreCheckResults(results, ctx);
  const meta = { owner: ctx.owner || undefined, name: ctx.name || undefined };

  let diff = null;
  if (opts.baseline) {
    const base = loadBaseline(opts.baseline);
    try {
      diff = diffApi(api, 'diffReports')(base, report);
    } catch (err) {
      throw new Error(`Failed to compute baseline diff: ${safeMessage(err)}`);
    }
  }

  if (opts.html) writeOutput(opts.html, api.renderHtml(report, meta));
  if (opts.markdown) writeOutput(opts.markdown, api.renderMarkdown(report, meta));
  if (opts.json) writeOutput(opts.json, `${JSON.stringify(report, null, 2)}\n`);
  if (opts.badge) writeOutput(opts.badge, api.renderBadge(report));

  if (diff && opts.diffMarkdown) {
    writeOutput(opts.diffMarkdown, diffApi(api, 'renderDiffMarkdown')(diff, meta));
  }
  if (diff && opts.diffJson) {
    writeOutput(opts.diffJson, `${JSON.stringify(diff, null, 2)}\n`);
  }

  // SARIF is opt-in: callers upload this file to GitHub code scanning.
  if (opts.sarif) {
    const sarifMeta = Object.assign({}, meta, {
      repo: meta.owner && meta.name ? `${meta.owner}/${meta.name}` : (meta.name || meta.owner || ''),
      version: VERSION
    });
    const sarif = require('../lib/sarif').renderSarif(report, sarifMeta);
    writeOutput(opts.sarif, `${JSON.stringify(sarif, null, 2)}\n`);
  }

  if (!opts.quiet) {
    process.stdout.write(`${api.renderTerminal(report, { color: !opts.noColor })}\n`);
  }
  if (opts.printDiff && diff) {
    process.stdout.write(`${diffApi(api, 'renderDiffTerminal')(diff, { color: !opts.noColor })}\n`);
  }

  // `--fix-dry-run` on its own should preview fixes for the checked local
  // directory; requiring users to also pass `--fix .` is needlessly cryptic.
  let fixTarget = opts.fix;
  if (!fixTarget && opts.fixDryRun) {
    const local = resolveTarget(opts.target).path;
    if (!local) {
      throw new Error('--fix-dry-run needs a local path; remote repositories cannot be modified');
    }
    fixTarget = local;
  }
  if (fixTarget) {
    const targetDir = path.resolve(fixTarget);
    const plans = api.planFixes(report, { targetDir });
    const outcome = api.applyFixes(plans, { dryRun: opts.fixDryRun });
    const created = outcome.created || [];
    const skipped = outcome.skipped || [];
    const errors = outcome.errors || [];
    const prefix = opts.fixDryRun ? 'Dry run — ' : '';
    process.stdout.write(
      `${prefix}fix in ${targetDir}: created ${created.length}, skipped ${skipped.length}, errors ${errors.length}\n`
    );
    if (created.length) process.stdout.write(`  created: ${created.map(label).join(', ')}\n`);
    if (skipped.length) process.stdout.write(`  skipped: ${skipped.map(label).join(', ')}\n`);
    for (const error of errors) process.stderr.write(`  error: ${label(error)}\n`);
    if (errors.length) process.exitCode = 2;
  }

  writeActionOutputs(report, opts, diff);
  writeActionSummary(report, meta, diff, api);

  if (opts.failUnder !== null && Number(report.score) < opts.failUnder) {
    process.exitCode = 1;
  }
  if (diff && opts.failDelta !== null && Number(diff.delta) < opts.failDelta) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  process.stderr.write(`repodoctor: ${safeMessage(err && err.message ? err.message : err)}\n`);
  process.exitCode = 2;
});
