'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('node:child_process');

const NODE = process.execPath;
const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'repodoctor.js');
const WORKFLOW_REL = '.github/workflows/repodoctor.yml';

function runInit(cwd, args = []) {
  return spawnSync(NODE, [CLI, 'init', ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true
  });
}

function makeTemp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repodoctor-init-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

function snapshot(root) {
  const out = [];
  function walk(dir, rel) {
    for (const name of fs.readdirSync(dir).sort()) {
      if (name === 'node_modules' || name === '.git') continue;
      const full = path.join(dir, name);
      const relative = rel ? path.join(rel, name) : name;
      const stat = fs.statSync(full);
      if (stat.isDirectory()) walk(full, relative);
      else out.push(`${relative}:${stat.size}:${stat.mtimeMs}`);
    }
  }
  walk(root, '');
  return out;
}

test('init creates the workflow and adds the README badge in the current directory', (t) => {
  const dir = makeTemp(t);
  const readme = ['# Demo Repo', '', 'Original content line.', '', '## Usage', '', 'Use it.', ''].join('\n');
  fs.writeFileSync(path.join(dir, 'README.md'), readme, 'utf8');

  const result = runInit(dir);
  assert.equal(result.status, 0, result.stderr);

  const wf = path.join(dir, WORKFLOW_REL);
  assert.ok(fs.existsSync(wf), 'workflow was not created');
  const yaml = fs.readFileSync(wf, 'utf8');
  for (const needle of [
    'name: RepoDoctor',
    'on:',
    'push:',
    'pull_request:',
    'branches: [main, master]',
    'permissions:',
    'contents: read',
    'uses: actions/checkout@v4',
    'uses: actions/setup-node@v4',
    "node-version: '22'",
    'npx repodoctor@latest . -o docs/repodoctor-report.html -j docs/repodoctor-report.json -m docs/repodoctor-report.md --no-color',
    'npx repodoctor@latest . --baseline docs/baseline.json --no-color',
    'uses: actions/upload-artifact@v4',
    'docs/repodoctor-report.html',
    'docs/repodoctor-report.json',
    'docs/repodoctor-report.md'
  ]) {
    assert.ok(yaml.includes(needle), `workflow is missing: ${needle}`);
  }
  assert.ok(yaml.indexOf('actions/checkout@v4') < yaml.indexOf('actions/setup-node@v4'));
  assert.match(result.stdout, /Created \.github\/workflows\/repodoctor\.yml/);
  assert.match(result.stdout, /RepoDoctor initialized\./);

  const updated = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  assert.ok(updated.includes(readme.slice(readme.indexOf('\n') + 1)), 'original README body changed');
  assert.ok(updated.includes('Checkup: `npx repodoctor@latest .`'));
  assert.ok(updated.includes('img.shields.io') && updated.includes('releases/latest'));
  assert.ok(updated.indexOf('img.shields.io') > updated.indexOf('# Demo Repo'), 'badge must follow first heading');
});

test('init inserts the badge after the first heading in a BOM-prefixed README', (t) => {
  const dir = makeTemp(t);
  fs.writeFileSync(path.join(dir, 'README.md'), '\uFEFF# BOM Repo\n\nBody line.\n', 'utf8');
  const result = runInit(dir);
  assert.equal(result.status, 0, result.stderr);
  const updated = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  const heading = updated.indexOf('# BOM Repo');
  const badge = updated.indexOf('img.shields.io');
  assert.ok(heading > -1 && badge > heading, 'badge must come after the BOM-prefixed heading');
  assert.ok(updated.includes('Body line.'));
});

test('a second init skips existing files without --force and overwrites with --force', (t) => {
  const dir = makeTemp(t);
  assert.equal(runInit(dir).status, 0);
  const wf = path.join(dir, WORKFLOW_REL);
  fs.writeFileSync(wf, 'CUSTOM MARKER\n', 'utf8');

  const second = runInit(dir);
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /Skipped existing \.github\/workflows\/repodoctor\.yml \(use --force to overwrite\)\./);
  assert.equal(fs.readFileSync(wf, 'utf8'), 'CUSTOM MARKER\n', 'workflow overwritten without --force');

  const forced = runInit(dir, ['--force']);
  assert.equal(forced.status, 0, forced.stderr);
  const yaml = fs.readFileSync(wf, 'utf8');
  assert.ok(yaml.includes('actions/checkout@v4'), '--force did not overwrite the workflow');
  assert.ok(!yaml.includes('CUSTOM MARKER'));
  assert.match(forced.stdout, /RepoDoctor initialized\./);

  const readmeText = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  assert.equal(
    (readmeText.match(/Checkup: `npx repodoctor@latest \.`/g) || []).length,
    1,
    'badge block was duplicated'
  );
});

test('init omits the baseline step when docs/baseline.json already exists', (t) => {
  const dir = makeTemp(t);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs', 'baseline.json'), '{}\n', 'utf8');
  const result = runInit(dir);
  assert.equal(result.status, 0, result.stderr);
  const yaml = fs.readFileSync(path.join(dir, WORKFLOW_REL), 'utf8');
  assert.ok(yaml.includes('uses: actions/checkout@v4'));
  assert.ok(!yaml.includes('--baseline'), 'baseline step should be omitted when a baseline exists');
});

test('init rejects arguments other than --force', (t) => {
  const dir = makeTemp(t);
  const bad = runInit(dir, ['--html', 'out.html']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /only --force|unexpected argument/i);
  assert.ok(!fs.existsSync(path.join(dir, WORKFLOW_REL)), 'invalid args still wrote files');
});

test('init writes only inside the current directory', (t) => {
  const dir = makeTemp(t);
  const before = snapshot(ROOT);
  const result = runInit(dir);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(snapshot(ROOT), before, 'init modified the repository directory');
  assert.ok(fs.existsSync(path.join(dir, WORKFLOW_REL)));
  assert.ok(fs.existsSync(path.join(dir, 'README.md')));
  const files = snapshot(dir).map((entry) => entry.split(':')[0]);
  assert.deepEqual(
    files,
    [WORKFLOW_REL.split('/').join(path.sep), 'README.md'].sort(),
    'unexpected files written in the temp dir'
  );
});
