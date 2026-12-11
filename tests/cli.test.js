'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('node:child_process');

const NODE = 'D:\\应用\\node.exe';
const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'repodoctor.js');

function run(args, cwd = ROOT, extraEnv = null) {
  return spawnSync(NODE, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true,
    env: extraEnv ? { ...process.env, ...extraEnv } : undefined
  });
}

function makeFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repodoctor-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));

  fs.mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });

  const readme = [
    '# Temp Fixture',
    '',
    'A tiny fixture used by the RepoDoctor CLI tests.',
    '',
    '![CI](https://img.shields.io/badge/ci-passing-green)',
    '',
    '## Install',
    '',
    '```sh',
    'git clone https://github.com/example/temp-fixture.git',
    'cd temp-fixture',
    'npm install',
    '```',
    '',
    '## Usage',
    '',
    '```sh',
    'node bin/example.js --check',
    'npm test',
    '```',
    '',
    'This paragraph exists so the README comfortably exceeds four hundred',
    'characters and exercises the documentation checks in the CLI test.'
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'README.md'), readme, 'utf8');
  fs.writeFileSync(path.join(dir, 'LICENSE'), 'MIT License\n\nCopyright (c) 2026 Example\n', 'utf8');
  fs.writeFileSync(path.join(dir, '.gitignore'), '.env\nnode_modules\ndist\n', 'utf8');
  fs.writeFileSync(path.join(dir, '.editorconfig'), 'root = true\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), '# Changelog\n\n## 1.0.0\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'tests', 'smoke.test.js'), "test('ok', () => {});\n", 'utf8');
  fs.writeFileSync(path.join(dir, '.github', 'workflows', 'ci.yml'), [
    'name: CI',
    'on: [push]',
    'jobs:',
    '  test:',
    '    strategy:',
    '      matrix:',
    '        node: [18, 20, 22]',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '      - run: npm test'
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'temp-fixture',
    version: '1.0.0',
    description: 'CLI test fixture',
    repository: 'https://github.com/example/temp-fixture',
    scripts: { test: 'node --test tests/smoke.test.js' },
    dependencies: {}
  }, null, 2), 'utf8');

  return dir;
}

test('--help lists every documented flag and exits 0', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage: repodoctor/);
  for (const flag of [
    '--html', '--markdown', '--json', '--badge', '--fix', '--fix-dry-run',
    '--fail-under', '--category', '--token', '--no-color', '--quiet', '--help', '--version'
  ]) {
    assert.ok(result.stdout.includes(flag), `help is missing ${flag}`);
  }
});

test('--version prints the package version and exits 0', () => {
  const result = run(['--version']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), '1.0.0');
});

test('bad options fail with exit code 2', () => {
  const unknown = run(['--bogus']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Unknown option/);
  const missing = run(['-o']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /Missing value/);
});

test('local fixture writes all four output formats', (t) => {
  const dir = makeFixture(t);
  const out = path.join(dir, 'out');
  const htmlFile = path.join(out, 'report.html');
  const mdFile = path.join(out, 'report.md');
  const jsonFile = path.join(out, 'report.json');
  const badgeFile = path.join(out, 'badge.svg');

  const result = run([
    dir,
    '-o', htmlFile,
    '-m', mdFile,
    '-j', jsonFile,
    '-b', badgeFile,
    '--no-color',
    '--quiet'
  ], dir);

  assert.equal(result.status, 0, result.stderr);
  for (const file of [htmlFile, mdFile, jsonFile, badgeFile]) {
    assert.ok(fs.existsSync(file), `missing output ${file}`);
  }

  const data = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  assert.ok(data.score >= 0 && data.score <= 100, `score ${data.score} out of range`);
  assert.equal(data.checks.length, 28);
  assert.ok(['A', 'B', 'C', 'D', 'F'].includes(data.grade));

  const badge = fs.readFileSync(badgeFile, 'utf8');
  assert.ok(badge.startsWith('<svg'), 'badge is not an SVG');

  const html = fs.readFileSync(htmlFile, 'utf8');
  assert.ok(html.includes(`Grade ${data.grade}`), 'HTML lacks grade');
  assert.ok(html.includes(`${data.score}/100`), 'HTML lacks score');

  const markdown = fs.readFileSync(mdFile, 'utf8');
  assert.match(markdown, /^# RepoDoctor/);
  assert.equal(result.stdout, '', '--quiet should suppress terminal output');
});

test('--fail-under above the score exits 1', (t) => {
  const dir = makeFixture(t);
  const result = run([dir, '--fail-under', '100', '--quiet'], dir);
  assert.equal(result.status, 1, result.stderr);
});

test('--no-color removes ANSI escapes from the terminal report', (t) => {
  const dir = makeFixture(t);
  const colored = run([dir], dir);
  const plain = run([dir, '--no-color'], dir);
  assert.equal(colored.status, 0, colored.stderr);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(colored.stdout, /\u001b\[/, 'default output should contain ANSI colors');
  assert.doesNotMatch(plain.stdout, /\u001b\[/, '--no-color left ANSI escapes');
});

test('--category scores only the requested category', (t) => {
  const dir = makeFixture(t);
  const jsonFile = path.join(dir, 'docs.json');
  const result = run([dir, '--category', 'docs', '-j', jsonFile, '--quiet'], dir);
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  assert.ok(data.checks.length > 0 && data.checks.length < 28);
  assert.ok(data.checks.every((check) => check.category === 'docs'));
});

test('--fix-dry-run never creates files in the target directory', (t) => {
  const dir = makeFixture(t);
  const fixDir = path.join(dir, 'fix-target');
  fs.mkdirSync(fixDir);
  const result = run([dir, '--fix', fixDir, '--fix-dry-run', '--quiet'], dir);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(fs.readdirSync(fixDir), []);
  assert.match(result.stdout, /Dry run/);
});

test('a supplied token is never echoed', (t) => {
  const dir = makeFixture(t);
  const secret = 'ghp_' + 'SUPERSECRETVALUE1234567890';
  const result = run([dir, '--token', secret, '--quiet'], dir);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!result.stdout.includes(secret), 'token leaked to stdout');
  assert.ok(!result.stderr.includes(secret), 'token leaked to stderr');
});

test('GitHub Action inputs and GITHUB_OUTPUT are honored', (t) => {
  const dir = makeFixture(t);
  const html = path.join(dir, 'action-report.html');
  const outputs = path.join(dir, 'github-output.txt');
  const result = run(['--quiet', '--no-color'], dir, {
    GITHUB_ACTIONS: 'true',
    INPUT_REPO: '',
    INPUT_PATH: dir,
    INPUT_TOKEN: '',
    INPUT_HTML: html,
    INPUT_MARKDOWN: '',
    INPUT_BADGE: '',
    INPUT_FAIL_UNDER: '0',
    INPUT_FIX: '',
    GITHUB_OUTPUT: outputs
  });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(fs.existsSync(html), 'INPUT_HTML was ignored');
  const written = fs.readFileSync(outputs, 'utf8');
  assert.match(written, /^score=\d+$/m);
  assert.match(written, /^grade=[A-F]$/m);
  assert.ok(written.includes(`report=${html}`), 'report path missing from GITHUB_OUTPUT');
});

test('explicit CLI flags override GitHub Action env inputs', (t) => {
  const dir = makeFixture(t);
  const envHtml = path.join(dir, 'env.html');
  const cliHtml = path.join(dir, 'cli.html');
  const result = run([dir, '-o', cliHtml, '--quiet'], dir, {
    INPUT_PATH: path.join(dir, 'does-not-exist'),
    INPUT_HTML: envHtml
  });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(fs.existsSync(cliHtml), 'explicit --html was ignored');
  assert.ok(!fs.existsSync(envHtml), 'INPUT_HTML should not override --html');
});
