'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { CHECKS, runChecks, redactSecrets } = require('../lib/checks.js');
const { scoreCheckResults, gradeFor, CATEGORY_WEIGHTS } = require('../lib/score.js');
const { collectContext } = require('../lib/collect.js');

const FIXED_NOW = '2026-06-01T00:00:00.000Z';
const EXPECTED = [
  ['readme', 'docs', 10], ['license', 'docs', 8], ['contributing', 'docs', 5],
  ['code_of_conduct', 'docs', 4], ['security_policy', 'docs', 4], ['changelog', 'docs', 4],
  ['docs_dir', 'docs', 3], ['badges', 'docs', 2], ['ci_workflow', 'automation', 10],
  ['ci_matrix', 'automation', 4], ['branch_protection', 'automation', 5],
  ['releases', 'automation', 5], ['dependabot', 'automation', 3],
  ['test_dir', 'testing', 8], ['test_script', 'testing', 6],
  ['coverage_config', 'testing', 3], ['test_ratio', 'testing', 4],
  ['lockfile', 'dependencies', 6], ['dep_count', 'dependencies', 5],
  ['package_metadata', 'dependencies', 4], ['secret_scan', 'security', 8],
  ['gitignore_env', 'security', 4], ['activity', 'activity', 6],
  ['bus_factor', 'activity', 5], ['issue_health', 'activity', 4],
  ['large_files', 'hygiene', 3], ['todo_density', 'hygiene', 2],
  ['editorconfig', 'hygiene', 2]
];

function makeCtx(overrides) {
  return Object.assign({
    source: 'local',
    name: 'demo',
    owner: null,
    path: null,
    ref: 'main',
    files: [],
    tree: [],
    languages: {},
    commits: [],
    contributors: [],
    ciWorkflows: [],
    packageInfo: null,
    github: null,
    limits: { truncated: false },
    tags: [],
    fileSizes: [],
    now: FIXED_NOW
  }, overrides || {});
}

function byId(results, id) {
  return results.find((r) => r.id === id);
}

function fake(id, weight, status, category) {
  return {
    id,
    title: id,
    category: category || 'docs',
    weight,
    severity: 'medium',
    status,
    detail: id,
    value: null
  };
}

test('CHECKS has exactly 28 checks in the specified order, categories and weights', () => {
  assert.equal(CHECKS.length, 28);
  const actual = CHECKS.map((c) => [c.id, c.category, c.weight]);
  assert.deepEqual(actual, EXPECTED);
  assert.deepEqual(CATEGORY_WEIGHTS.map((c) => [c.name, c.weight]), [
    ['docs', 40], ['automation', 27], ['testing', 21], ['dependencies', 15],
    ['security', 12], ['activity', 15], ['hygiene', 7]
  ]);
});

test('all checks run without throwing on empty and minimal contexts', () => {
  const valid = new Set(['pass', 'warn', 'fail', 'skip', 'info']);
  for (const input of [undefined, {}, makeCtx()]) {
    const results = runChecks(input);
    assert.equal(results.length, 28);
    assert.deepEqual(results.map((r) => r.id), EXPECTED.map((e) => e[0]));
    for (const r of results) {
      assert.ok(valid.has(r.status), `${r.id}: invalid status ${r.status}`);
      assert.equal(typeof r.detail, 'string');
      assert.ok(r.detail.length <= 180, `${r.id}: detail too long`);
      for (const key of ['id', 'title', 'category', 'weight', 'severity', 'status', 'detail', 'value']) {
        assert.ok(Object.prototype.hasOwnProperty.call(r, key), `${r.id}: missing ${key}`);
      }
      if (r.status === 'warn' || r.status === 'fail') {
        assert.ok(r.fix, `${r.id}: warn/fail requires a fix`);
        assert.ok(r.fix.title && (r.fix.template || r.fix.command || r.fix.url), `${r.id}: fix is not concrete`);
      }
    }
  }
});

test('scoring math uses pass=1, warn=0.6, fail=0 and excludes skip/info', () => {
  const results = [
    fake('a', 10, 'pass'),
    fake('b', 10, 'warn'),
    fake('c', 10, 'fail'),
    fake('d', 50, 'skip'),
    fake('e', 50, 'info')
  ];
  const report = scoreCheckResults(results, makeCtx());
  assert.equal(report.score, 53); // (10 + 6 + 0) / 30 = 53.33… -> 53
  assert.equal(report.grade, 'F');
  assert.equal(report.categories.find((c) => c.name === 'docs').score, 53);
  assert.equal(report.categories.find((c) => c.name === 'docs').weight, 40);
  assert.equal(report.meta.checksTotal, 5);
  assert.equal(report.meta.checksRun, 3);
  assert.equal(report.meta.source, 'local');
  assert.equal(report.meta.generatedAt, FIXED_NOW);
  assert.equal(report.checks, results);
});

test('grade boundaries are 90/80/70/60 with F below 60', () => {
  for (const [score, grade] of [[100, 'A'], [90, 'A'], [80, 'B'], [70, 'C'], [60, 'D'], [59, 'F'], [0, 'F']]) {
    assert.equal(gradeFor(score), grade);
    const report = scoreCheckResults([fake('p', score, 'pass'), fake('f', 100 - score, 'fail')], makeCtx());
    assert.equal(report.score, score);
    assert.equal(report.grade, grade);
  }
});

test('skip results are excluded from the denominator entirely', () => {
  const report = scoreCheckResults([fake('pass', 10, 'pass'), fake('skip', 1000, 'skip')], makeCtx());
  assert.equal(report.score, 100);
  assert.equal(report.meta.checksRun, 1);
  assert.equal(report.meta.checksTotal, 2);
  const empty = scoreCheckResults([fake('skip', 10, 'skip')], makeCtx());
  assert.equal(empty.score, 0);
  assert.equal(empty.grade, 'F');
});

test('recommendations are impact-sorted and capped at 8', () => {
  const results = Array.from({ length: 12 }, (_, i) => fake(`c${i}`, i + 1, 'fail'));
  const report = scoreCheckResults(results, makeCtx());
  assert.equal(report.recommendations.length, 8);
  assert.deepEqual(report.recommendations.map((r) => r.id), [
    'c11', 'c10', 'c9', 'c8', 'c7', 'c6', 'c5', 'c4'
  ]);
  assert.deepEqual(report.recommendations.map((r) => r.impact), [12, 11, 10, 9, 8, 7, 6, 5]);
  for (let i = 1; i < report.recommendations.length; i += 1) {
    assert.ok(report.recommendations[i - 1].impact >= report.recommendations[i].impact);
  }
  const warnReport = scoreCheckResults([fake('w', 10, 'warn')], makeCtx());
  assert.equal(warnReport.recommendations[0].impact, 4);
});

test('secret_scan detects GitHub and AWS credentials and redacts them', () => {
  const token = `ghp_${'A'.repeat(24)}`;
  const awsKey = `AKIA${'B'.repeat(16)}`;
  const results = runChecks(makeCtx({
    files: [{ path: 'config.js', size: 120, content: `const t = "${token}";\nconst k = "${awsKey}";\n` }]
  }));
  const scan = byId(results, 'secret_scan');
  assert.equal(scan.status, 'fail');
  assert.ok(!scan.detail.includes(token), 'detail leaked the GitHub token');
  assert.ok(!scan.detail.includes(awsKey), 'detail leaked the AWS key');
  assert.ok(/redacted/i.test(scan.detail));
  assert.ok(scan.fix && scan.fix.url);
  assert.equal(redactSecrets(`token ${token} key ${awsKey}`), 'token ghp_*** key AKIA***');
});

test('README check passes a complete README and fails a missing one', () => {
  const good = `# Demo\n\n## Install\n\nnpm install demo\n\n## Usage\n\n${'Run the demo with npm start. '.repeat(20)}`;
  assert.equal(byId(runChecks(makeCtx({
    files: [{ path: 'README.md', size: good.length, content: good }]
  })), 'readme').status, 'pass');
  const failed = byId(runChecks(makeCtx()), 'readme');
  assert.equal(failed.status, 'fail');
  assert.ok(failed.fix && /README\.md/.test(failed.fix.command));
});

test('required docs and CI fail with concrete template fixes', () => {
  const results = runChecks(makeCtx());
  const expectedTemplates = {
    license: 'LICENSE.tpl',
    contributing: 'CONTRIBUTING.tpl',
    code_of_conduct: 'CODE_OF_CONDUCT.tpl',
    security_policy: 'SECURITY.tpl',
    changelog: 'CHANGELOG.tpl',
    dependabot: 'DEPENDABOT.tpl',
    ci_workflow: 'CI_NODE.tpl',
    editorconfig: 'EDITORCONFIG.tpl'
  };
  for (const [id, template] of Object.entries(expectedTemplates)) {
    const r = byId(results, id);
    assert.equal(r.status, 'fail', id);
    assert.equal(r.fix.template, template, id);
  }
});

test('branch_protection skips locally and reports GitHub state', () => {
  assert.equal(byId(runChecks(makeCtx()), 'branch_protection').status, 'skip');
  const gh = (branchProtection) => makeCtx({ source: 'github', github: { branchProtection } });
  assert.equal(byId(runChecks(gh(null)), 'branch_protection').status, 'skip');
  const passed = byId(runChecks(gh(true)), 'branch_protection');
  assert.equal(passed.status, 'pass');
  const failed = byId(runChecks(gh(false)), 'branch_protection');
  assert.equal(failed.status, 'fail');
  assert.ok(failed.fix && /github\.com/.test(failed.fix.url));
});

test('local collection reads files and degrades gracefully outside a git repo', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repodoctor-test-'));
  try {
    fs.writeFileSync(path.join(dir, 'README.md'), '# Demo\n\n## Install\n\nnpm i\n\n## Usage\n\nnpm start\n');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }));
    const ctx = await collectContext({ path: dir, maxFiles: 400 });
    assert.equal(ctx.source, 'local');
    assert.equal(ctx.path, dir);
    assert.ok(ctx.files.some((f) => f.path === 'README.md'));
    assert.equal(ctx.packageInfo.name, 'demo');
    assert.deepEqual(ctx.commits, []);
    assert.equal(ctx.limits.truncated, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
