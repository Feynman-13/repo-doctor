'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { diffReports } = require('../lib/diff.js');
const { renderDiffMarkdown, renderDiffTerminal } = require('../lib/report.js');

const PAYLOAD = `<script>alert('xss')</script>`;

// Compact 28-check catalog [id, category, weight] mirroring SPEC.md.
const CATALOG = [
  ['readme', 'docs', 10], ['license', 'docs', 8], ['contributing', 'docs', 5],
  ['code_of_conduct', 'docs', 4], ['security_policy', 'docs', 4], ['changelog', 'docs', 4],
  ['docs_dir', 'docs', 3], ['badges', 'docs', 2],
  ['ci_workflow', 'automation', 10], ['ci_matrix', 'automation', 4],
  ['branch_protection', 'automation', 5], ['releases', 'automation', 5],
  ['dependabot', 'automation', 3],
  ['test_dir', 'testing', 8], ['test_script', 'testing', 6],
  ['coverage_config', 'testing', 3], ['test_ratio', 'testing', 4],
  ['lockfile', 'dependencies', 6], ['dep_count', 'dependencies', 5],
  ['package_metadata', 'dependencies', 4],
  ['secret_scan', 'security', 8], ['gitignore_env', 'security', 4],
  ['activity', 'activity', 6], ['bus_factor', 'activity', 5],
  ['issue_health', 'activity', 4],
  ['large_files', 'hygiene', 3], ['todo_density', 'hygiene', 2],
  ['editorconfig', 'hygiene', 2]
];

// All-pass pair used to isolate neutral skip/info behaviour.
function makePair(baseStatus, headStatus) {
  function build(status) {
    return {
      score: 50,
      grade: 'F',
      checks: CATALOG.map(function (entry) {
        return { id: entry[0], title: entry[0], category: entry[1], weight: entry[2], status: status };
      }),
      meta: { generatedAt: '2026-12-01T00:00:00Z', source: 'local', name: 'widget', owner: 'acme' }
    };
  }
  return { base: build(baseStatus), head: build(headStatus) };
}

// Two synthetic 28-check reports with a known mix of improvements and regressions.
function makeReports() {
  const baseStatus = {};
  const headStatus = {};
  CATALOG.forEach(function (entry) {
    baseStatus[entry[0]] = 'pass';
    headStatus[entry[0]] = 'pass';
  });

  // fixed: two weight-10 ties (id decides order), then one weight-8 check.
  [['readme', 'fail', 'pass'], ['ci_workflow', 'warn', 'pass'], ['test_dir', 'fail', 'pass']]
    .forEach(function (change) { baseStatus[change[0]] = change[1]; headStatus[change[0]] = change[2]; });
  // broken: includes a weight-3 tie to exercise the id tie-break.
  [['secret_scan', 'pass', 'fail'], ['dep_count', 'warn', 'fail'],
    ['coverage_config', 'pass', 'fail'], ['docs_dir', 'pass', 'fail'], ['badges', 'pass', 'fail']]
    .forEach(function (change) { baseStatus[change[0]] = change[1]; headStatus[change[0]] = change[2]; });
  // changed: ordinary shifts plus neutral skip/info transitions.
  [['license', 'pass', 'warn'], ['activity', 'fail', 'warn'],
    ['contributing', 'pass', 'warn'], ['branch_protection', 'skip', 'pass'],
    ['issue_health', 'pass', 'skip']]
    .forEach(function (change) { baseStatus[change[0]] = change[1]; headStatus[change[0]] = change[2]; });

  function build(statuses, score, grade, generatedAt) {
    return {
      score: score,
      grade: grade,
      categories: [
        { name: 'docs', score: score - 20, weight: 40 },
        { name: 'automation', score: score - 5, weight: 27 },
        { name: 'testing', score: score, weight: 21 }
      ],
      checks: CATALOG.map(function (entry, i) {
        return {
          id: entry[0],
          title: i === 0 ? 'Check ' + entry[0] + ' ' + PAYLOAD : 'Check ' + entry[0],
          category: entry[1],
          weight: entry[2],
          severity: 'medium',
          status: statuses[entry[0]],
          detail: i === 1 ? 'Detail for ' + entry[0] + ' ' + PAYLOAD : 'Detail for ' + entry[0],
          value: i
        };
      }),
      recommendations: [],
      meta: {
        generatedAt: generatedAt, source: 'local', name: 'widget', owner: 'acme',
        checksTotal: 28, checksRun: 24
      }
    };
  }

  return {
    base: build(baseStatus, 68, 'D', '2026-12-01T00:00:00Z'),
    head: build(headStatus, 80, 'B', '2026-12-12T00:00:00Z')
  };
}

test('diffReports computes score/grade deltas, category deltas and a one-sentence summary', function () {
  const pair = makeReports();
  const d = diffReports(pair.base, pair.head);
  assert.equal(pair.base.checks.length, 28);
  assert.equal(pair.head.checks.length, 28);
  assert.equal(d.base.score, 68);
  assert.equal(d.head.score, 80);
  assert.equal(d.delta, 12);
  assert.equal(d.gradeDelta, 'D → B (+2 grades)');
  assert.equal(d.base.grade, 'D');
  assert.equal(d.head.grade, 'B');
  assert.equal(d.base.generatedAt, '2026-12-01T00:00:00Z');
  assert.equal(d.head.generatedAt, '2026-12-12T00:00:00Z');
  assert.equal(d.summary, 'Score improved by 12 points (D → B): fixed 3 checks, broke 5.');
  const docs = d.categories.find(function (c) { return c.name === 'docs'; });
  assert.deepEqual(docs, { name: 'docs', baseScore: 48, headScore: 60, delta: 12 });
  assert.equal(d.unchanged, 15);
  // Inputs are never mutated.
  assert.equal(pair.base.score, 68);
  assert.equal(pair.head.checks[0].status, 'pass');
});

test('diffReports classifies and sorts fixed, broken and changed by weight then id', function () {
  const pair = makeReports();
  const d = diffReports(pair.base, pair.head);
  assert.deepEqual(d.fixed.map(function (c) { return c.id; }), ['ci_workflow', 'readme', 'test_dir']);
  assert.deepEqual(d.broken.map(function (c) { return c.id; }),
    ['secret_scan', 'dep_count', 'coverage_config', 'docs_dir', 'badges']);
  assert.deepEqual(d.changed.map(function (c) { return c.id; }),
    ['license', 'activity', 'branch_protection', 'contributing', 'issue_health']);
  assert.deepEqual(d.fixed[0], {
    id: 'ci_workflow', title: 'Check ci_workflow', category: 'automation', weight: 10
  });
  const license = d.changed.find(function (c) { return c.id === 'license'; });
  assert.equal(license.from, 'pass');
  assert.equal(license.to, 'warn');
  assert.ok(license.baseDetail.includes('Detail for license'));
  assert.ok(license.headDetail.includes(PAYLOAD));
});

test('skip/info transitions are neutral: changed only, never fixed or broken', function () {
  const cases = [['skip', 'pass'], ['pass', 'skip'], ['skip', 'info'], ['info', 'fail']];
  cases.forEach(function (transition) {
    const d = diffReports(makePair(transition[0], transition[1]).base,
      makePair(transition[0], transition[1]).head);
    assert.equal(d.fixed.length, 0, 'fixed for ' + transition.join('->'));
    assert.equal(d.broken.length, 0, 'broken for ' + transition.join('->'));
    assert.equal(d.changed.length, 28, 'changed for ' + transition.join('->'));
    assert.equal(d.changed[0].from, transition[0]);
    assert.equal(d.changed[0].to, transition[1]);
    assert.equal(d.unchanged, 0);
  });
  const same = diffReports(makePair('skip', 'skip').base, makePair('skip', 'skip').head);
  assert.equal(same.unchanged, 28);
  assert.equal(same.changed.length, 0);
});

test('diffReports rejects reports without checks or a numeric score', function () {
  const pair = makeReports();
  assert.throws(function () { diffReports(null, pair.head); }, /base report/);
  assert.throws(function () { diffReports(pair.base, null); }, /head report/);
  assert.throws(function () { diffReports({ score: 50 }, pair.head); }, /base .*checks/);
  assert.throws(function () { diffReports(pair.base, { checks: [] }); }, /head .*score/);
  assert.throws(function () { diffReports(Object.assign({}, pair.base, { score: '68' }), pair.head); },
    /numeric score/);
});

test('real report.json shape is accepted (identical reports produce an empty diff)', function () {
  const file = path.join(__dirname, '..', 'docs', 'demo', 'report.json');
  const report = JSON.parse(fs.readFileSync(file, 'utf8'));
  const d = diffReports(report, report);
  const count = report.checks.length;
  assert.ok(count >= 36, `expected the demo report to include all checks, got ${count}`);
  assert.equal(d.delta, 0);
  assert.equal(d.gradeDelta, 'A → A (+0 grades)');
  assert.equal(d.fixed.length, 0);
  assert.equal(d.broken.length, 0);
  assert.equal(d.changed.length, 0);
  assert.equal(d.unchanged, count);
  assert.equal(d.summary, 'Score unchanged (A → A): fixed 0 checks, broke 0.');
});

test('both renderers include key strings and escape a script payload', function () {
  const pair = makeReports();
  const d = diffReports(pair.base, pair.head);
  const md = renderDiffMarkdown(d, { owner: 'acme', name: 'widget' });
  const term = renderDiffTerminal(d, { color: false });

  [md, term].forEach(function (out) {
    assert.equal(typeof out, 'string');
    assert.ok(out.length > 0);
    assert.ok(out.includes('RepoDoctor diff'));
    assert.ok(out.includes('68') && out.includes('80'));
    assert.ok(out.includes('ci_workflow') && out.includes('secret_scan'));
    assert.ok(!out.includes(PAYLOAD), 'raw payload leaked');
    assert.ok(out.includes('&lt;script&gt;'), 'escaped payload missing');
    assert.ok(!/\x1b\[/.test(out), 'color:false must emit no ANSI codes');
  });

  assert.ok(md.startsWith('# RepoDoctor diff for acme/widget'));
  assert.ok(md.includes('**Before → After:'));
  assert.ok(md.includes('D → B'));
  assert.ok(md.includes('+12 points'));
  assert.ok(md.includes('| Category | Before | After | Δ |'));
  assert.ok(md.includes('## Fixed') && md.includes('- [x]'));
  assert.ok(md.includes('## Regressed'));
  assert.ok(md.includes('## Changed'));
  assert.ok(md.includes('| Check | From | To | Before detail | After detail |'));
  assert.ok(md.includes('Generated by [RepoDoctor]'));
  assert.ok(term.includes('Score 68 (D) -> 80 (B)'));
  assert.ok(term.includes('CATEGORIES') && term.includes('CHECKS'));
  assert.ok(term.includes('+ Fixed: 3') && term.includes('- Broken: 5'));
  assert.ok(term.includes('~ Changed: 5') && term.includes('Unchanged: 15'));
  assert.ok(term.includes('[') && term.includes('#') && term.includes('-'), 'ASCII bar missing');
  assert.ok(term.includes('Generated by RepoDoctor'));
});

test('renderDiffTerminal emits ANSI only when color is not false', function () {
  const pair = makeReports();
  const d = diffReports(pair.base, pair.head);
  assert.ok(!/\x1b\[/.test(renderDiffTerminal(d, { color: false })));
  assert.ok(/\x1b\[/.test(renderDiffTerminal(d)), 'default follows renderTerminal (color on)');
  assert.ok(/\x1b\[/.test(renderDiffTerminal(d, { color: true })));
});
