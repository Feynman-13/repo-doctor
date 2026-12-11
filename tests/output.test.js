'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { renderTerminal, renderMarkdown, renderHtml, renderBadge } = require('../lib/report.js');
const { planFixes, applyFixes } = require('../lib/fixer.js');

const PAYLOAD = `<img src=x onerror=alert(1)>&"'`;

const IDS = [
  'readme', 'license', 'contributing', 'code_of_conduct', 'security_policy', 'changelog',
  'docs_dir', 'badges', 'ci_workflow', 'ci_matrix', 'branch_protection', 'releases',
  'dependabot', 'test_dir', 'test_script', 'coverage_config', 'test_ratio', 'lockfile',
  'dep_count', 'package_metadata', 'secret_scan', 'gitignore_env', 'activity',
  'bus_factor', 'issue_health', 'large_files', 'todo_density', 'editorconfig'
];

const CATEGORY_BY_ID = {
  readme: 'docs', license: 'docs', contributing: 'docs', code_of_conduct: 'docs',
  security_policy: 'docs', changelog: 'docs', docs_dir: 'docs', badges: 'docs',
  ci_workflow: 'automation', ci_matrix: 'automation', branch_protection: 'automation',
  releases: 'automation', dependabot: 'automation', test_dir: 'testing',
  test_script: 'testing', coverage_config: 'testing', test_ratio: 'testing',
  lockfile: 'dependencies', dep_count: 'dependencies', package_metadata: 'dependencies',
  secret_scan: 'security', gitignore_env: 'security', activity: 'activity',
  bus_factor: 'activity', issue_health: 'activity', large_files: 'hygiene',
  todo_density: 'hygiene', editorconfig: 'hygiene'
};

const TEMPLATE_BY_ID = {
  license: 'LICENSE', contributing: 'CONTRIBUTING', code_of_conduct: 'CODE_OF_CONDUCT',
  security_policy: 'SECURITY', changelog: 'CHANGELOG', editorconfig: 'EDITORCONFIG',
  dependabot: 'DEPENDABOT', ci_workflow: 'CI_NODE'
};

const STATUS_CYCLE = ['pass', 'warn', 'fail', 'skip', 'info'];

function makeReport() {
  const checks = IDS.map(function (id, i) {
    let status = STATUS_CYCLE[i % STATUS_CYCLE.length];
    if (TEMPLATE_BY_ID[id]) status = 'fail';
    const fix = TEMPLATE_BY_ID[id]
      ? { title: 'Add ' + id, template: TEMPLATE_BY_ID[id] }
      : (status === 'fail' || status === 'warn'
          ? { title: 'Improve ' + id, command: 'review ' + id }
          : undefined);
    return {
      id: id,
      title: 'Check: ' + id,
      category: CATEGORY_BY_ID[id],
      weight: 4,
      severity: 'medium',
      status: status,
      detail: 'Detail for ' + id + ' — ' + PAYLOAD,
      value: i,
      fix: fix
    };
  });

  return {
    score: 91,
    grade: 'A',
    categories: [
      { name: 'docs', score: 78, weight: 40 },
      { name: 'automation', score: 60, weight: 27 },
      { name: 'testing', score: 45, weight: 21 },
      { name: 'dependencies', score: 82, weight: 15 },
      { name: 'security', score: 91, weight: 12 },
      { name: 'activity', score: 70, weight: 19 },
      { name: 'hygiene', score: 55, weight: 7 }
    ],
    checks: checks,
    recommendations: [
      {
        id: 'ci_workflow', title: 'Add a CI workflow',
        detail: 'Run tests on every push and pull request.', impact: 10,
        fix: { title: 'Add CI', template: 'CI_NODE', command: 'node --test tests/*.test.js' }
      },
      {
        id: 'license', title: 'Add a LICENSE file',
        detail: 'Publish under a clear open-source license.', impact: 8,
        fix: { title: 'Add LICENSE', template: 'LICENSE' }
      },
      {
        id: 'branch_protection', title: 'Enable branch protection',
        detail: 'Require reviews before merging.', impact: 5,
        fix: { title: 'Docs', url: 'https://docs.github.com/en/repositories' }
      }
    ],
    meta: {
      generatedAt: '2026-12-12T01:00:00Z', source: 'local', name: 'repo-doctor',
      owner: 'Feynman-13', durationMs: 123, checksTotal: 28, checksRun: 28
    }
  };
}

function withEvilMeta(report) {
  return Object.assign({}, report, {
    meta: Object.assign({}, report.meta, { name: PAYLOAD })
  });
}

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('synthetic report covers all 28 checks and all five statuses', function () {
  const report = makeReport();
  assert.equal(report.checks.length, 28);
  const statuses = new Set(report.checks.map(function (c) { return c.status; }));
  assert.deepEqual(Array.from(statuses).sort(), ['fail', 'info', 'pass', 'skip', 'warn']);
});

test('all four renderers return non-empty strings', function () {
  const report = makeReport();
  const outputs = [
    renderTerminal(report, { color: false }),
    renderMarkdown(report, {}),
    renderHtml(report, {}),
    renderBadge(report)
  ];
  outputs.forEach(function (out) {
    assert.equal(typeof out, 'string');
    assert.ok(out.length > 0);
  });
});

test('renderTerminal respects color:false and shows bars, symbols and recommendations', function () {
  const report = makeReport();
  const plain = renderTerminal(report, { color: false });
  assert.ok(!/\x1b\[/.test(plain), 'color:false must emit no ANSI codes');
  assert.ok(plain.includes('91/100'));
  assert.ok(plain.includes('Grade A'));
  assert.ok(plain.includes('CATEGORIES'));
  assert.ok(plain.includes('TOP RECOMMENDATIONS'));
  ['✓', '!', '✗', '–'].forEach(function (symbol) {
    assert.ok(plain.includes(symbol), 'missing status symbol ' + symbol);
  });
  ['█', '░'].forEach(function (block) {
    assert.ok(plain.includes(block), 'missing category bar block ' + block);
  });
  const colored = renderTerminal(report, { color: true });
  assert.ok(/\x1b\[/.test(colored), 'color:true must emit ANSI codes');
});

test('renderMarkdown contains score, both tables and a fix checklist', function () {
  const md = renderMarkdown(makeReport(), { owner: 'acme', name: 'widget' });
  assert.ok(md.startsWith('# RepoDoctor report for acme/widget'));
  assert.ok(md.includes('**Score: 91/100 — Grade A**'));
  assert.ok(md.includes('| Category | Score | Weight |'));
  assert.ok(md.includes('| Status | Check | Category | Detail |'));
  assert.ok(md.includes('- [ ]'));
  assert.ok(md.includes('Generated by [RepoDoctor]'));
  const escaped = renderMarkdown(withEvilMeta(makeReport()), {});
  assert.ok(!escaped.includes(PAYLOAD), 'raw payload leaked into Markdown');
  assert.ok(escaped.includes('&lt;img'));
});

test('renderHtml is self-contained, escaped, filterable and printable', function () {
  const html = renderHtml(withEvilMeta(makeReport()), {});
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(!/<script[^>]*\bsrc\s*=/i.test(html), 'no <script src> allowed');
  assert.ok(!/https?:\/\/(?:cdn|unpkg|jsdelivr|cdnjs|fonts\.googleapis|fonts\.gstatic)/i.test(html), 'no CDN URLs');
  assert.ok(!html.includes(PAYLOAD), 'raw payload leaked into HTML');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('&amp;') && html.includes('&quot;') && html.includes('&#39;'));
  assert.ok(html.includes('Grade A'));
  assert.ok(html.includes('<svg') && html.includes('stroke-dasharray'));
  assert.ok(html.includes('data-filter="pass"'));
  assert.ok(html.includes('@media print'));
  assert.ok(html.includes('@media(max-width:640px)'));
  assert.equal((html.match(/data-status="/g) || []).length, 28);
});

test('renderBadge is a valid escaped SVG with a computed width', function () {
  const badge = renderBadge(withEvilMeta(makeReport()));
  assert.ok(badge.startsWith('<svg'));
  assert.ok(badge.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(badge.includes('<title>'));
  assert.ok(badge.includes('aria-label='));
  assert.ok(!badge.includes(PAYLOAD));
  assert.ok(badge.includes('&lt;img'));
  assert.ok(badge.includes('RepoDoctor: A'));
  assert.ok(badge.includes('91/100'));
  const width = Number(/width="(\d+)"/.exec(badge)[1]);
  assert.ok(width > 0);
  const narrower = renderBadge(Object.assign({}, makeReport(), { score: 9 }));
  assert.ok(Number(/width="(\d+)"/.exec(narrower)[1]) < width);
  ['A', 'B', 'C', 'D', 'F'].forEach(function (grade) {
    assert.ok(renderBadge(Object.assign({}, makeReport(), { grade: grade })).startsWith('<svg'));
  });
});

test('planFixes plans missing files and skips files that already exist', function () {
  const dir = tempDir('rd-plan-');
  try {
    fs.mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'LICENSE'), 'already here');
    fs.writeFileSync(path.join(dir, '.github', 'workflows', 'ci.yml'), 'already here');

    const plans = planFixes(makeReport(), { targetDir: dir });
    const plannedPaths = plans.map(function (p) { return p.path; }).sort();
    assert.deepEqual(plannedPaths, [
      '.editorconfig', '.github/dependabot.yml', 'CHANGELOG.md', 'CODE_OF_CONDUCT.md',
      'CONTRIBUTING.md', 'SECURITY.md'
    ]);
    assert.ok(!plannedPaths.includes('LICENSE'));
    assert.ok(!plannedPaths.includes('.github/workflows/ci.yml'));

    plans.forEach(function (plan) {
      assert.ok(plan.id);
      assert.ok(plan.content.length > 0);
      assert.ok(!/\{\{[A-Z_]+\}\}/.test(plan.content), 'unresolved placeholder in ' + plan.path);
    });
    const contributing = plans.find(function (p) { return p.path === 'CONTRIBUTING.md'; });
    assert.ok(contributing.content.includes('https://github.com/Feynman-13/repo-doctor'));
    assert.ok(contributing.content.includes('# Contributing to repo-doctor'));
    assert.ok(contributing.content.includes(String(new Date().getFullYear())) === false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CI template keeps GitHub ${{ ... }} expressions and the required matrix', function () {
  const dir = tempDir('rd-ci-');
  try {
    const plans = planFixes(makeReport(), { targetDir: dir });
    const ci = plans.find(function (p) { return p.path === '.github/workflows/ci.yml'; });
    assert.ok(ci, 'CI plan missing');
    assert.ok(ci.content.includes('${{ matrix.node-version }}'));
    assert.ok(ci.content.includes('node-version: [18, 20, 22]'));
    assert.ok(ci.content.includes('node --test tests/*.test.js'));
    const dep = plans.find(function (p) { return p.path === '.github/dependabot.yml'; });
    assert.ok(dep && dep.content.includes('interval: "weekly"'));
    assert.ok(dep.content.includes('package-ecosystem: "npm"'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('applyFixes dryRun writes nothing; real run creates files without overwriting', function () {
  const dir = tempDir('rd-apply-');
  try {
    const plans = planFixes(makeReport(), { targetDir: dir });
    const dry = applyFixes(plans, { dryRun: true });
    assert.equal(dry.created.length, plans.length);
    assert.equal(dry.skipped.length, 0);
    assert.equal(dry.errors.length, 0);
    assert.equal(fs.readdirSync(dir).length, 0, 'dryRun must not create files');

    const real = applyFixes(plans, {});
    assert.equal(real.created.length, plans.length);
    assert.equal(real.errors.length, 0);
    plans.forEach(function (p) {
      assert.ok(fs.existsSync(path.join(dir, p.path)), 'not created: ' + p.path);
    });

    const before = fs.readFileSync(path.join(dir, plans[0].path), 'utf8');
    const again = applyFixes(plans, {});
    assert.equal(again.created.length, 0);
    assert.equal(again.skipped.length, plans.length);
    assert.equal(again.errors.length, 0);
    assert.equal(fs.readFileSync(path.join(dir, plans[0].path), 'utf8'), before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('all eight templates exist on disk', function () {
  const root = path.join(__dirname, '..', 'templates');
  ['LICENSE', 'CONTRIBUTING', 'SECURITY', 'CHANGELOG', 'CODE_OF_CONDUCT',
    'EDITORCONFIG', 'DEPENDABOT', 'CI_NODE'].forEach(function (name) {
    assert.ok(fs.existsSync(path.join(root, name + '.tpl')), 'missing template ' + name);
  });
});
