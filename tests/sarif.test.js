'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('node:child_process');

const { renderSarif } = require('../lib/sarif.js');

const NODE = process.execPath;
const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'repodoctor.js');

function makeReport() {
  const checks = [
    { id: 'readme', title: 'README present', category: 'docs', weight: 5, status: 'pass', detail: 'README looks good' },
    { id: 'license', title: 'LICENSE present', category: 'docs', weight: 5, status: 'warn', detail: 'LICENSE needs a clear license line' },
    { id: 'ci_workflow', title: 'CI workflow', category: 'automation', weight: 8, status: 'fail', detail: 'No CI workflow found' },
    { id: 'activity', title: 'Recent activity', category: 'activity', weight: 3, status: 'skip', detail: 'Skipped without GitHub data' },
    { id: 'todo_density', title: 'TODO density', category: 'hygiene', weight: 2, status: 'info', detail: 'Informational only' }
  ];
  return {
    score: 62,
    grade: 'D',
    checks,
    meta: { generatedAt: '2026-12-12T01:00:00.000Z' }
  };
}

const META = { repo: 'Feynman-13/repo-doctor', generatedAt: '2026-12-12T02:00:00.000Z' };

test('renderSarif emits a SARIF 2.1.0 envelope and one rule per check', () => {
  const log = renderSarif(makeReport(), META);
  assert.equal(log.$schema, 'https://json.schemastore.org/sarif-2.1.0.json');
  assert.equal(log.version, '2.1.0');
  assert.equal(log.runs.length, 1);
  const driver = log.runs[0].tool.driver;
  assert.equal(driver.name, 'RepoDoctor');
  assert.equal(typeof driver.version, 'string');
  assert.ok(driver.version.length > 0);
  assert.equal(driver.informationUri, 'https://github.com/Feynman-13/repo-doctor');
  assert.equal(driver.rules.length, 5);
  const rule = driver.rules[0];
  assert.equal(rule.id, 'readme');
  assert.equal(rule.name, 'README present');
  assert.equal(rule.shortDescription.text, 'README present');
  assert.equal(rule.fullDescription.text, 'README looks good');
  assert.equal(rule.helpUri, 'https://github.com/Feynman-13/repo-doctor#checks');
  const untitled = renderSarif({ score: 1, checks: [{ id: 'bare' }] }, META).runs[0].tool.driver.rules[0];
  assert.equal(untitled.name, 'bare');
  assert.equal(untitled.shortDescription.text, 'bare');
});

test('every check becomes a result with the mapped level and report properties', () => {
  const report = makeReport();
  const log = renderSarif(report, META);
  const results = log.runs[0].results;
  assert.equal(results.length, report.checks.length);
  const byId = new Map(results.map((result) => [result.ruleId, result]));
  const expected = {
    readme: 'none',
    license: 'warning',
    ci_workflow: 'error',
    activity: 'none',
    todo_density: 'none'
  };
  for (const [id, level] of Object.entries(expected)) {
    assert.equal(byId.get(id).level, level, id);
  }
  for (const check of report.checks) {
    const message = byId.get(check.id).message.text;
    assert.ok(message.includes(check.title), `message lacks title for ${check.id}`);
    assert.ok(message.includes(check.detail), `message lacks detail for ${check.id}`);
  }
  assert.deepEqual(byId.get('ci_workflow').properties, {
    score: 62,
    grade: 'D',
    category: 'automation',
    status: 'fail',
    weight: 8
  });
});

test('run.properties carries metadata and stable sha256 fingerprints', () => {
  const log = renderSarif(makeReport(), META);
  const props = log.runs[0].properties;
  assert.equal(props.score, 62);
  assert.equal(props.grade, 'D');
  assert.equal(props.generatedAt, META.generatedAt);
  assert.equal(props.repo, 'Feynman-13/repo-doctor');
  assert.deepEqual(Object.keys(props.partialFingerprints).sort(), [
    'activity', 'ci_workflow', 'license', 'readme', 'todo_density'
  ]);
  const expected = crypto.createHash('sha256')
    .update('Feynman-13/repo-doctor|ci_workflow').digest('hex');
  assert.equal(props.partialFingerprints.ci_workflow, expected);
  assert.deepEqual(
    renderSarif(makeReport(), META).runs[0].properties.partialFingerprints,
    props.partialFingerprints
  );
  const other = renderSarif(makeReport(), { repo: 'acme/other' });
  assert.notEqual(other.runs[0].properties.partialFingerprints.ci_workflow, expected);
});

test('meta defaults to {} and malformed reports throw clear errors', () => {
  const log = renderSarif(makeReport());
  assert.equal(log.runs[0].properties.repo, '');
  assert.equal(log.runs[0].properties.generatedAt, '2026-12-12T01:00:00.000Z');
  assert.throws(() => renderSarif(null), /report/);
  assert.throws(() => renderSarif({ score: 10 }), /checks/);
  assert.throws(() => renderSarif({ checks: [] }), /score/);
});

function makeFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repodoctor-sarif-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'README.md'), [
    '# Temp Fixture',
    '',
    'A tiny fixture used by the RepoDoctor SARIF CLI test.',
    '',
    '## Install',
    '',
    '```sh',
    'git clone https://github.com/example/temp-fixture.git',
    'npm install',
    'npm test',
    '```',
    '',
    'This paragraph exists so the README comfortably exceeds four hundred',
    'characters and exercises the documentation checks in the CLI test.'
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(dir, 'LICENSE'), 'MIT License\n\nCopyright (c) 2026 Example\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'tests', 'smoke.test.js'), "test('ok', () => {});\n", 'utf8');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'temp-fixture',
    version: '1.0.0',
    description: 'SARIF CLI test fixture',
    repository: 'https://github.com/example/temp-fixture',
    scripts: { test: 'node --test tests/smoke.test.js' }
  }, null, 2), 'utf8');
  return dir;
}

function run(args, cwd, extraEnv) {
  return spawnSync(NODE, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true,
    env: extraEnv ? { ...process.env, ...extraEnv } : undefined
  });
}

test('--help documents the --sarif flag', () => {
  const result = run(['--help'], ROOT);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--sarif <file>/);
});

test('CLI --sarif writes pretty SARIF JSON alongside normal outputs', (t) => {
  const dir = makeFixture(t);
  const sarifFile = path.join(dir, 'out', 'report.sarif');
  const jsonFile = path.join(dir, 'out', 'report.json');
  const result = run([dir, '--sarif', sarifFile, '-j', jsonFile, '--quiet', '--no-color'], dir);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(fs.existsSync(sarifFile), 'SARIF file was not written');
  const text = fs.readFileSync(sarifFile, 'utf8');
  assert.ok(text.includes('\n  "runs": ['), 'SARIF output should be pretty-printed');
  const log = JSON.parse(text);
  assert.equal(log.$schema, 'https://json.schemastore.org/sarif-2.1.0.json');
  assert.equal(log.version, '2.1.0');
  const report = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  assert.equal(log.runs[0].results.length, report.checks.length);
  assert.equal(log.runs[0].tool.driver.rules.length, report.checks.length);
  assert.equal(log.runs[0].properties.score, report.score);
  assert.match(log.runs[0].properties.repo, /temp-fixture/);
});

test('CLI accepts INPUT_SARIF from action env without an explicit flag', (t) => {
  const dir = makeFixture(t);
  const sarifFile = path.join(dir, 'action.sarif');
  const result = run(['--quiet', '--no-color'], dir, {
    GITHUB_ACTIONS: 'true',
    INPUT_PATH: dir,
    INPUT_SARIF: sarifFile
  });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(fs.existsSync(sarifFile), 'INPUT_SARIF was ignored');
  const log = JSON.parse(fs.readFileSync(sarifFile, 'utf8'));
  assert.equal(log.version, '2.1.0');
});
