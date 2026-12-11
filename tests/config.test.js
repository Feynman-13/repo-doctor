'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { loadConfig, applyConfig } = require('../lib/config.js');

const NODE = process.execPath;
const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'repodoctor.js');

function makeDir(t, prefix = 'repodoctor-config-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function run(args, cwd, env = {}) {
  return spawnSync(NODE, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true,
    env: {
      ...process.env,
      GITHUB_ACTIONS: '',
      INPUT_PATH: '',
      INPUT_REPO: '',
      INPUT_TOKEN: '',
      INPUT_CONFIG: '',
      ...env
    }
  });
}

function makeRepo(t) {
  const dir = makeDir(t, 'repodoctor-config-cli-');
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'README.md'), [
    '# Temp Fixture',
    '',
    'A tiny fixture used by the RepoDoctor configuration tests.',
    '',
    '## Install',
    '',
    '```sh',
    'npm install',
    '```',
    '',
    '## Usage',
    '',
    '```sh',
    'node bin/example.js --check',
    '```',
    '',
    'This paragraph exists so the README comfortably exceeds four hundred',
    'characters and exercises the documentation checks in the config test.'
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(dir, 'LICENSE'), 'MIT License\n\nCopyright (c) 2026 Example\n', 'utf8');
  fs.writeFileSync(path.join(dir, '.gitignore'), '.env\nnode_modules\ndist\n', 'utf8');
  fs.writeFileSync(path.join(dir, '.editorconfig'), 'root = true\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), '# Changelog\n\n## 1.0.0\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'tests', 'smoke.test.js'), "test('ok', () => {});\n", 'utf8');
  writeJson(path.join(dir, 'package.json'), {
    name: 'temp-config-fixture',
    version: '1.0.0',
    description: 'CLI config test fixture',
    repository: 'https://github.com/example/temp-config-fixture',
    scripts: { test: 'node --test tests/smoke.test.js' },
    dependencies: {}
  });
  return dir;
}

function reportOf(result, jsonFile) {
  assert.equal(result.status, 0, result.stderr);
  assert.ok(fs.existsSync(jsonFile), `missing report ${jsonFile}`);
  return JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
}

function checkById(report, id) {
  const found = report.checks.find((check) => check.id === id);
  assert.ok(found, `no check result for ${id}`);
  return found;
}

test('loads .repodoctor.json with ignore, weights and failUnder', (t) => {
  const dir = makeDir(t);
  writeJson(path.join(dir, '.repodoctor.json'), {
    failUnder: 75,
    ignore: ['license'],
    weights: { readme: 42 }
  });

  const config = loadConfig(dir);
  assert.equal(config.failUnder, 75);
  assert.equal(config.failDelta, 0);
  assert.deepEqual(config.ignore, ['license']);
  assert.equal(config.weights.readme, 42);
});

test('accepts kebab-case threshold keys', (t) => {
  const dir = makeDir(t);
  writeJson(path.join(dir, '.repodoctor.json'), {
    'fail-under': 60,
    'fail-delta': 3
  });
  const config = loadConfig(dir);
  assert.equal(config.failUnder, 60);
  assert.equal(config.failDelta, 3);
});

test('falls back to the package.json repodoctor field', (t) => {
  const dir = makeDir(t);
  writeJson(path.join(dir, 'package.json'), {
    name: 'demo',
    repodoctor: {
      failDelta: 2,
      ignore: ['badges', 'editorconfig'],
      weights: { READMe: 11 }
    }
  });

  const config = loadConfig(dir);
  assert.equal(config.failUnder, 0);
  assert.equal(config.failDelta, 2);
  assert.deepEqual(config.ignore, ['badges', 'editorconfig']);
  assert.equal(config.weights.READMe, 11);
});

test('missing or non-object configuration yields an empty config', (t) => {
  const empty = makeDir(t);
  assert.deepEqual(loadConfig(empty), { failUnder: 0, failDelta: 0, ignore: [], weights: {} });

  const dir = makeDir(t);
  writeJson(path.join(dir, 'package.json'), { name: 'demo', repodoctor: 'not-an-object' });
  assert.deepEqual(loadConfig(dir), { failUnder: 0, failDelta: 0, ignore: [], weights: {} });
});

test('an explicit config path wins over .repodoctor.json and package.json', (t) => {
  const dir = makeDir(t);
  writeJson(path.join(dir, '.repodoctor.json'), { failUnder: 10, ignore: ['readme'] });
  writeJson(path.join(dir, 'package.json'), { repodoctor: { failUnder: 20 } });
  const explicit = path.join(dir, 'custom.json');
  writeJson(explicit, { failUnder: 90, weights: { license: 5 } });

  const config = loadConfig(dir, explicit);
  assert.equal(config.failUnder, 90);
  assert.deepEqual(config.ignore, []);
  assert.equal(config.weights.license, 5);
});

test('malformed, unreadable and non-object configs throw with the path', (t) => {
  const dir = makeDir(t);
  const malformed = path.join(dir, 'broken.json');
  fs.writeFileSync(malformed, '{ this is not JSON', 'utf8');
  assert.throws(() => loadConfig(dir, malformed), (err) =>
    err instanceof Error && err.message.includes(malformed));

  const missing = path.join(dir, 'does-not-exist.json');
  assert.throws(() => loadConfig(dir, missing), (err) =>
    err instanceof Error && err.message.includes(missing));

  const arrayFile = path.join(dir, 'array.json');
  fs.writeFileSync(arrayFile, '[]', 'utf8');
  assert.throws(() => loadConfig(dir, arrayFile), (err) =>
    err instanceof Error && err.message.includes(arrayFile));
});

test('wrong types, negatives and non-positive weights throw clear errors', (t) => {
  const dir = makeDir(t);
  const cases = [
    [{ failUnder: '80' }, /failUnder/],
    [{ failUnder: -1 }, /failUnder/],
    [{ 'fail-delta': NaN }, /fail-delta/],
    [{ ignore: 'license' }, /ignore/],
    [{ ignore: [42] }, /ignore\[0\]/],
    [{ weights: [] }, /weights/],
    [{ weights: { readme: 0 } }, /weights\.readme/],
    [{ weights: { readme: -3 } }, /weights\.readme/]
  ];
  for (let i = 0; i < cases.length; i += 1) {
    const [raw, pattern] = cases[i];
    const file = path.join(dir, `case-${i}.json`);
    fs.writeFileSync(file, JSON.stringify(raw), 'utf8');
    assert.throws(() => loadConfig(dir, file), (err) =>
      err instanceof Error && pattern.test(err.message) && err.message.includes(file));
  }
});

test('applyConfig ignores unknown ids and never mutates its inputs', () => {
  const results = [
    { id: 'readme', weight: 10, status: 'pass', detail: 'ok', extra: 1 },
    { id: 'license', weight: 8, status: 'fail', detail: 'missing', fix: { title: 'Add' } }
  ];
  const config = {
    failUnder: 0,
    failDelta: 0,
    ignore: ['LICENSE', 'ghost'],
    weights: { README: 42, ghost: 99 }
  };
  const before = JSON.parse(JSON.stringify(results));
  const out = applyConfig(results, config);

  assert.notEqual(out, results);
  assert.deepEqual(results, before, 'input array was mutated');

  assert.equal(out[0].weight, 42);
  assert.equal(out[0].status, 'pass');
  assert.equal(out[0].detail, 'ok');
  assert.equal(out[0].extra, 1);
  assert.equal(out[1].status, 'skip');
  assert.equal(out[1].detail, 'Ignored by .repodoctor config.');
  assert.equal(out[1].weight, 8);
  assert.deepEqual(out[1].fix, { title: 'Add' });
  assert.equal(out.length, 2);
});

test('applyConfig with an empty config returns a shallow array copy', () => {
  const results = [{ id: 'readme', weight: 10, status: 'pass' }];
  for (const config of [undefined, null, {}, { failUnder: 0, failDelta: 0, ignore: [], weights: {} }]) {
    const out = applyConfig(results, config);
    assert.notEqual(out, results);
    assert.equal(out[0], results[0]);
  }
});

test('CLI --config applies ignore and weight overrides to the JSON report', (t) => {
  const dir = makeRepo(t);
  // A conflicting local config must be overridden by the explicit path.
  writeJson(path.join(dir, '.repodoctor.json'), { ignore: ['readme'] });
  const configFile = path.join(dir, 'custom-config.json');
  writeJson(configFile, { ignore: ['license'], weights: { readme: 42 } });
  const jsonFile = path.join(dir, 'report.json');

  const result = run([
    dir, '--config', configFile, '--json', jsonFile, '--no-color', '--quiet'
  ], dir);
  const report = reportOf(result, jsonFile);

  const license = checkById(report, 'license');
  assert.equal(license.status, 'skip');
  assert.equal(license.detail, 'Ignored by .repodoctor config.');
  assert.equal(license.weight, 8);

  const readme = checkById(report, 'readme');
  assert.equal(readme.weight, 42, 'configured weight was not applied');
  assert.notEqual(readme.status, 'skip', 'explicit config should override .repodoctor.json');
});

test('CLI reads .repodoctor.json and uses config failUnder unless overridden', (t) => {
  const dir = makeRepo(t);
  writeJson(path.join(dir, '.repodoctor.json'), { failUnder: 100 });
  const jsonFile = path.join(dir, 'report.json');
  const args = [dir, '--json', jsonFile, '--no-color', '--quiet'];

  const fromConfig = run(args, dir);
  assert.equal(fromConfig.status, 1, fromConfig.stderr);
  assert.ok(fs.existsSync(jsonFile), 'config failUnder prevented report output');

  const overridden = run(args.concat(['--fail-under', '0']), dir);
  assert.equal(overridden.status, 0, overridden.stderr);
});

test('INPUT_CONFIG is recognized in action mode without a --config flag', (t) => {
  const dir = makeRepo(t);
  const configFile = path.join(dir, 'action-config.json');
  writeJson(configFile, { ignore: ['LICENSE'] });
  const jsonFile = path.join(dir, 'report.json');

  const result = run(['--json', jsonFile, '--no-color', '--quiet'], dir, {
    GITHUB_ACTIONS: 'true',
    INPUT_PATH: dir,
    INPUT_CONFIG: configFile,
    INPUT_HTML: ''
  });
  const report = reportOf(result, jsonFile);
  assert.equal(checkById(report, 'license').status, 'skip');
});
