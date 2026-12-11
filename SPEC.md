# RepoDoctor — Internal Build Specification (v1)

Goal: one command gives any Git repository an honest health report (0–100, grade A–F) plus the exact files/commands to fix what is wrong. Zero runtime dependencies, Node.js 18+, works offline on a local clone and online for public GitHub repos.

Public pages: `https://feynman-13.github.io/repo-doctor/`, online checker at `docs/online.html`.
Repo: `https://github.com/Feynman-13/repo-doctor`.

## Contract: context object (produced by lib/collect.js)

```js
{
  source: 'local' | 'github',
  name: 'repo-doctor',
  owner: 'Feynman-13' | null,
  path: 'D:\\做梦\\repo-doctor' | null,
  ref: 'main',
  files: [ { path:'README.md', size:1234, content:'...' } ], // text <200 KB, max 400 files
  tree: ['README.md', ...],
  languages: { JavaScript: 12345 },
  commits: [ { hash:'abc1234', author:'Name', email:'a@b.c', date:'2026-01-01T00:00:00Z', message:'feat: x', files:['a.js'] } ], // newest first, max 300
  contributors: [ { name:'Name', commits:12 } ],
  ciWorkflows: [ { path:'.github/workflows/ci.yml', content:'...' } ],
  packageInfo: null | { name, version, description, repository, scripts:{}, dependencies:{}, devDependencies:{} },
  github: null | {
    fork, archived, stargazers_count, open_issues_count, default_branch,
    created_at, pushed_at, license:null|{spdx_id}, topics:[], has_issues,
    releases:0, workflows:0, issuesClosed:0, issuesOpen:0, prMerged:0, prOpen:0,
    contributorsCount:0, branchProtection:null|boolean
  },
  limits: { truncated:false }
}
```

`collectContext({ path, repo, token, maxFiles })` returns a Promise. For `repo` use `https://api.github.com/repos/{owner}/{repo}` plus `/git/trees/{default_branch}?recursive=1`, `/languages`, `/contributors?per_page=100`, `/commits?per_page=100`, `/releases`, `/issues?state=closed&per_page=1`, `/pulls?state=closed&per_page=1`, `/branches/{branch}/protection` (404 → false), and raw content for only the important files listed below. Unauthenticated calls must be allowed; `token` is optional Bearer. Fail gracefully: a failed optional endpoint yields empty data, never throws.

Important files for content collection: `README*`, `LICENSE*`, `CONTRIBUTING*`, `CODE_OF_CONDUCT*`, `SECURITY*`, `CHANGELOG*`, `*.md` in root (max 8), `.gitignore`, `.editorconfig`, `package.json`, `action.yml`, `.github/dependabot.yml`, and files under `.github/workflows/`.

Local mode reads the same paths from disk, gets commits with `git log --pretty=format:%H%x1f%an%x1f%ae%x1f%aI%x1f%s --name-only -n 300`, contributors from that log, and language bytes by file extension map. Never shell out with unescaped user input; use `child_process.execFileSync('git', [...])` with cwd.

## Contract: checks (lib/checks.js → lib/score.js)

`CHECKS` is an ordered array of `{ id, title, category, weight, severity, run(ctx) }`. `runChecks(ctx)` returns raw results:

```js
{ id, title, category, weight, severity, status:'pass'|'warn'|'fail'|'skip'|'info', detail:string, value:any, fix?:{ title, command?:string, url?:string, template?:string } }
```

`scoreCheckResults(results, ctx)` returns:

```js
{
  score: 0-100, grade:'A'|'B'|'C'|'D'|'F',
  categories:[ { name, score, weight } ],
  checks: results,
  recommendations:[ { id, title, detail, impact:number, fix } ], // top 8, weighted impact desc
  meta:{ generatedAt, source, name, owner, durationMs, checksTotal, checksRun }
}
```

Status points: pass=1, warn=0.6, fail=0, skip/info excluded from denominator. Round score to nearest integer. Grade: ≥90 A, ≥80 B, ≥70 C, ≥60 D, else F.

Categories (display weights reported by `lib/score.js`, with the number of checks per category in parentheses): `docs` 40 (8), `automation` 27 (8), `testing` 21 (4), `dependencies` 15 (7), `security` 12 (2), `activity` 15 (3), `hygiene` 7 (4). Overall score uses check weights only; category weights are display metadata.

Exact 36 check ids (in this order; a missing optional signal is `skip`, not `fail`):
1 readme (docs,10) — README exists and ≥400 chars with heading + install + usage signals.
2 license (docs,8) — LICENSE* exists; `skip` only if ctx.github.license is null AND no local file? No: absent = fail.
3 contributing (docs,5)
4 code_of_conduct (docs,4)
5 security_policy (docs,4)
6 changelog (docs,4)
7 docs_dir (docs,3) — `docs/` or `documentation/` with ≥1 file.
8 badges (docs,2) — README contains `![` or shields.io.
9 ci_workflow (automation,10) — `.github/workflows/*` non-empty.
10 ci_matrix (automation,4) — any workflow contains `matrix:`.
11 branch_protection (automation,5) — GitHub-only; `skip` locally or when API returns null.
12 releases (automation,5) — ≥1 release/tag; GitHub uses github.releases, local uses `git tag`.
13 dependabot (automation,3) — `.github/dependabot.yml`.
14 test_dir (testing,8) — `test/`, `tests/`, or `spec/`.
15 test_script (testing,6) — packageInfo.scripts.test exists.
16 coverage_config (testing,3) — `coverage`/`nyc`/`c8` config or `jest.config`/`vitest.config`.
17 test_ratio (testing,4) — test files / source files ≥0.1; `skip` if no source files detected.
18 lockfile (dependencies,6) — package-lock.json / yarn.lock / pnpm-lock.yaml / Gemfile.lock / Cargo.lock / poetry.lock.
19 dep_count (dependencies,5) — pass ≤20, warn ≤50, fail >50.
20 package_metadata (dependencies,4) — name/version/description/repository all present; `skip` if no package.json.
21 secret_scan (security,8) — regex for `ghp_`, `gho_`, `github_pat_`, `AKIA`, `-----BEGIN ... PRIVATE KEY-----`, `password\s*=\s*['"]...` in collected text; redact matches in detail.
22 gitignore_env (security,4) — `.gitignore` includes `.env`, `node_modules`, `dist`/`build`.
23 activity (activity,6) — newest commit within 90 days pass, 180 warn, else fail; `skip` if no commits.
24 bus_factor (activity,5) — distinct git authors plus `Co-authored-by:` trailers: ≥3 pass, 2 warn, 1 fail; `skip` if no commits.
25 issue_health (activity,4) — GitHub closed/(closed+open) ≥0.6 pass, ≥0.3 warn, else fail; `skip` without github.
26 large_files (hygiene,3) — no tracked file >1 MB (warn 1–5 MB, fail >5 MB).
27 todo_density (hygiene,2) — TODO/FIXME per 1000 lines <1 pass, <3 warn, else fail; `skip` if no code text.
28 editorconfig (hygiene,2) — `.editorconfig` exists.
29 python_manifest (dependencies,3) — `skip` without any `.py` path; pass when `pyproject.toml`, `requirements.txt`, `Pipfile` or `poetry.lock` exists; otherwise fail with `pip freeze > requirements.txt`.
30 python_venv_ignored (hygiene,2) — `skip` without any `.py` path; pass when `.gitignore` ignores `venv/`, `.venv/` or `env/`; warn otherwise with a fix to add `.venv/` (a bare `.env` does not count).
31 go_module (dependencies,3) — `skip` without any `.go` path; pass with `go.mod` and `go.sum`; warn when `go.mod` exists without `go.sum`; fail without `go.mod`; fix `go mod init`.
32 go_format_in_ci (automation,2) — `skip` without any `.go` path; pass when a CI workflow runs `gofmt`/`go fmt`/`go vet`; warn otherwise with `go fmt ./...` plus GitHub Actions docs.
33 rust_manifest (dependencies,3) — `skip` without any `.rs` path; pass with `Cargo.toml` and `Cargo.lock`; warn when only `Cargo.toml` exists (library crates legitimately omit the lockfile); fail without either; fix `cargo init`.
34 rust_format_in_ci (automation,2) — `skip` without any `.rs` path; pass when a CI workflow runs `cargo fmt` or `clippy`; warn otherwise with `cargo fmt --check --all` plus GitHub Actions docs.
35 java_build_file (dependencies,3) — `skip` without any `.java`/`.kt` path; pass with `pom.xml`, `build.gradle`, `build.gradle.kts` or `build.sbt`; otherwise fail with Maven/Gradle docs.
36 java_wrapper (automation,2) — `skip` without any `.java`/`.kt` path; pass with `mvnw`/`mvnw.cmd` or `gradlew`/`gradlew.bat`; warn otherwise with `mvn -N wrapper:wrapper` or `gradle wrapper`.

Checks 29–36 are relevance-gated: a check `skip`s when its language is absent from `ctx.tree`/`ctx.files`, so repos without Python, Go, Rust or Java keep the score they had before v1.2.0. Language presence is detected from paths only (`.py`, `.go`, `.rs`, `.java`/`.kt`), never from `ctx.languages` alone.

Every fail/warn must include a concrete `fix`: `template` for missing files, `command` for generated actions, `url` for GitHub settings (e.g. branch protection docs). Keep detail ≤180 chars, no fabricated data.

## Contract: outputs (lib/report.js, lib/fixer.js)

- `renderTerminal(report,{color})` — compact boxed table, category bars, top recommendations, grade.
- `renderMarkdown(report,{owner,name})` — README-ready Markdown with score table and fix checklist.
- `renderHtml(report,{owner,name})` — single self-contained HTML: gauge, category bars, check table with pass/warn/fail/skip chips, recommendations, printable CSS, no CDN/JS required.
- `renderBadge(report)` — flat SVG badge `RepoDoctor: A (91/100)` with grade color A/B green, C yellow, D/F red; escape text.
- `planFixes(report,{targetDir})` → `[{id,path,content}]` from templates; never plan a file that already exists.
- `applyFixes(plans,{dryRun})` → `{created:[],skipped:[],errors:[]}`; never overwrite.

Templates (owned by fixer agent): `templates/LICENSE.tpl`, `CONTRIBUTING.tpl`, `SECURITY.tpl`, `CHANGELOG.tpl`, `CODE_OF_CONDUCT.tpl`, `EDITORCONFIG.tpl`, `DEPENDABOT.tpl`, `CI_NODE.tpl`. Placeholders `{{YEAR}}`, `{{OWNER}}`, `{{REPO}}`, `{{NAME}}`. Post-process: strip `{{*}}` with sensible defaults.

## CLI + package (bin/repodoctor.js, index.js, package.json)

Node 18+, CommonJS, `"bin":{"repodoctor":"bin/repodoctor.js"}`, `"engines":{"node":">=18"}`, `npm test` → explicit `node --test tests/a.test.js ...` (never `node --test tests/` on Node 22). `index.js` re-exports collectContext, runChecks, scoreCheckResults, analyze (collect→checks→score), renderers, planFixes, applyFixes, CHECKS.

`analyze(options)` = `const ctx = await collectContext(options); const results = runChecks(ctx); const report = scoreCheckResults(results, ctx); return {ctx, report};`.

CLI flags: `repodoctor [path|owner/repo] [-o report.html] [-m report.md] [-j data.json] [-b badge.svg] [--fix <dir>] [--fix-dry-run] [--fail-under N] [--category docs,testing] [--token T] [--no-color] [--quiet] [--help] [--version]`. Default target `.`. Exit 0 normally; exit 1 only when `--fail-under N` given and score < N; exit 2 on fatal error. When `--fix <dir>` given, apply plans there (dry run if `--fix-dry-run`) and print created/skipped.

`--sarif <path>` — write SARIF 2.1.0 results for all checks (fail=error, warn=warning, others=none), no default output.

`--config <file>` — load an explicit local config file instead of the default `.repodoctor.json` (or the `repodoctor` object in `package.json` when that file is absent). Local checkups read config from the target directory; CLI flags take precedence over config values; GitHub API mode is unaffected.

Local config schema (all keys optional): `failUnder` / `fail-under` (number, default for `--fail-under`), `failDelta` / `fail-delta` (number, default for `--fail-delta`), `ignore` (array of check ids; ignored ids are reported as `skip`, not removed), `weights` (object mapping check ids to positive numbers). Example: `{ "failUnder": 80, "ignore": ["bus_factor"], "weights": { "license": 12 } }`.

`init [--force]` bootstraps the current directory only (never git history): writes `.github/workflows/repodoctor.yml` (push/PR on main/master, checkout@v4, setup-node@v4 Node 22, checkup with HTML/JSON/MD outputs and `--no-color`, baseline comparison only when `docs/baseline.json` is absent, upload-artifact@v4) and inserts a RepoDoctor badge + `Checkup: npx repodoctor@latest .` line after the first README heading if no badge exists; skips existing files unless `--force`, prints actions, exits 2 on unexpected args.

## Browser build + web (docs/, scripts/build-browser.js)

`scripts/build-browser.js` reads `lib/checks.js`, `lib/score.js`, `lib/report.js` and emits `docs/repodoctor.browser.js`: an IIFE assigning `window.RepoDoctor = { CHECKS, runChecks, scoreCheckResults, renderHtml, renderBadge }` after evaluating the three sources with a local `module`/`exports` shim. Regenerate after any lib change. No CDN, no inline `<script>` in generated HTML beyond the engine reference.

`docs/index.html` = landing page: hero with live score demo, 36-check grid, install commands, sample terminal/Markdown/HTML output, CLI/Action examples, FAQ, CTA. `docs/online.html` = browser checker: input `owner/repo` or GitHub URL, `?repo=` autoload, calls minimal GitHub REST (repo, contents of important paths, languages, contributors, commits, releases), builds the same ctx shape, runs `RepoDoctor.runChecks` + `scoreCheckResults`, renders report. Show clear errors for API rate limits (403) and private repos. Beautiful responsive CSS, dark/light, no external requests except api.github.com.

`docs/demo/report.json` and `docs/demo/report.html` are generated from this repo itself by CLI after implementation.

## GitHub integration

`action.yml` name `RepoDoctor`, inputs: `repo` (default `''` meaning local workspace), `path` (default `.`), `token`, `html` (default `repodoctor.html`), `markdown` (default `''`), `badge` (default `''`), `fail-under` (default `0`), `fix` (default `''`). Outputs: `score`, `grade`, `report`. Runs `node bin/repodoctor.js` via `runs.using: 'node20'`.

`.github/workflows/ci.yml`: Node 18/20/22 matrix, explicit test files, also generates `report.json` artifact. `.github/workflows/pages.yml`: build demo report from self then deploy `/docs` with Pages. `.github/workflows/demo.yml`: run Action on push to main. `.github/dependabot.yml` uses `package-ecosystem: npm`.

`README.md` must include: pitch, quick start, sample output, check catalog table (36 rows), outputs, GitHub Action YAML, "How scoring works", "What we deliberately don't do" (no fake data, no secret exfiltration), license, contribution. `CHANGELOG.md` starts at 1.0.0. `assets/banner.svg`, `assets/logo.svg`, `assets/badge-live.svg` (generated).

## Rules for all agents
- Only use the current model. No new npm dependencies. No network calls except GitHub public REST during collection and web view. No fabricated scores in docs — use placeholders marked `example` or generate from the real self-report.
- Never overwrite a file you did not create. Write only inside your assigned path list.
- Communicate integration needs to `lead` via send_message when blocked.
