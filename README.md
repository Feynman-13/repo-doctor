# RepoDoctor

> **Give any repository a checkup in one command.**

[![release](https://img.shields.io/badge/release-v1.7.0-blue)](https://github.com/Feynman-13/repo-doctor/releases/latest)
[![Node](https://img.shields.io/badge/node-%3E%3D18-green)](https://nodejs.org/)
[![license](https://img.shields.io/badge/license-MIT-yellow)](LICENSE)
[![CI](https://img.shields.io/badge/CI-workflow-blue)](https://github.com/Feynman-13/repo-doctor/actions/workflows/ci.yml)

[中文文档](README.zh-CN.md) · [在线体检 / Online checker](https://feynman-13.github.io/repo-doctor/online.html)

RepoDoctor gives any Git repository an honest health report: **36 weighted checks across 7 categories**, rolled into a single **0–100 score** and an **A–F grade**. Every warning and failure comes with the exact file to add or command to run, so you can fix what matters instead of guessing.

It has zero runtime dependencies, runs fully offline on any local clone, and can also check any public GitHub repository by name.

**Ecosystem-aware.** Version 1.2.0 adds eight checks for Python, Go, Rust, and Java projects. They activate only when that language's sources are present in the repository; otherwise they are skipped and never penalize a repo that doesn't use them.

![RepoDoctor landing page](docs/assets/landing-preview.png)

![Generated health report](docs/assets/report-preview.png)

![Browser checker running against a public repository](docs/assets/online-preview.png)

## Bootstrap in one command

Bootstrap CI and a README badge for any repo in one shot:

```sh
npx repodoctor@latest init
```

It creates `.github/workflows/repodoctor.yml` and, if the README has no RepoDoctor badge yet, inserts a badge plus a `Checkup:` line (`npx repodoctor@latest .`) right after the first heading. It writes only in the current directory and never touches git history. Existing files are skipped unless you pass `--force`, which overwrites the workflow; an existing badge block is never duplicated.

The generated workflow runs on push and pull requests to `main`/`master`, checks out with `actions/checkout@v4`, sets up Node.js 22 with `actions/setup-node@v4`, runs the checkup with HTML/JSON/Markdown outputs and `--no-color`, and uploads them with `actions/upload-artifact@v4`. A baseline comparison step is added only when `docs/baseline.json` does not exist yet. Shortened excerpt:

```yaml
on:
  push:
    branches: [main, master]
  pull_request:
    branches: [main, master]
jobs:
  checkup:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - run: npx repodoctor@latest . -o docs/repodoctor-report.html -j docs/repodoctor-report.json -m docs/repodoctor-report.md --no-color
      - run: npx repodoctor@latest . --baseline docs/baseline.json --no-color  # only when no baseline exists
      - uses: actions/upload-artifact@v4
        with:
          name: repodoctor-report
          path: docs/repodoctor-report.*
```

`init` prints what it created or skipped; unexpected arguments exit with code `2`.

## Quick start

Checks that don't apply to a repository are reported as `skip` and excluded from scoring.

```sh
npx github:Feynman-13/repo-doctor . -o report.html
```

Check a public repository without cloning it, and get Markdown:

```sh
npx github:Feynman-13/repo-doctor facebook/react --markdown report.md
```

Preview the fixes it would generate without writing anything:

```sh
npx github:Feynman-13/repo-doctor . --fix-dry-run
```

Or clone the repository and run it directly with Node.js 18+ — there are no dependencies to install:

```sh
git clone https://github.com/Feynman-13/repo-doctor.git
cd repo-doctor
node bin/repodoctor.js . -o report.html
```

## Configure checks

RepoDoctor reads `.repodoctor.json` from the target directory, or the `repodoctor` field in `package.json` if that file is absent:

```json
{
  "failUnder": 80,
  "ignore": ["bus_factor"],
  "weights": { "license": 12 }
}
```

The same settings can live in `package.json` instead:

```json
{
  "name": "my-repo",
  "repodoctor": {
    "failUnder": 80,
    "ignore": ["bus_factor"],
    "weights": { "license": 12 }
  }
}
```

Pass `--config <file>` to use an explicit file instead:

```sh
npx repodoctor@latest . --config path/to/custom.json
```

All keys are optional. `failUnder` / `fail-under` and `failDelta` / `fail-delta` are numbers that set the default `--fail-under` and `--fail-delta` thresholds; `ignore` is an array of check ids (ignored ids are reported as `skip`, not removed from the report); `weights` maps check ids to positive numbers. CLI flags win over config values. Configuration applies to local workspace checkups only — GitHub API mode is unchanged.

## Example output

The block below is illustrative only — your numbers will reflect your own repository.

```text
$ repodoctor . -o report.html

  RepoDoctor  ·  repo-doctor  ·  local
  ─────────────────────────────────────────
  SCORE  91 / 100              GRADE  A
  ─────────────────────────────────────────
  docs          ████████░░   95%
  automation    ███████░░░   89%
  testing       ██████░░░░   86%
  dependencies  ████████░░  100%
  security      ████████░░  100%
  activity      ██████░░░░   85%
  hygiene       █████░░░░░   71%
  ─────────────────────────────────────────
  Top fixes
   1  code_of_conduct   add CODE_OF_CONDUCT.md
   2  ci_matrix         add a matrix strategy to CI
   3  docs_dir          add a docs/ folder
  ─────────────────────────────────────────
  HTML report written to report.html
```

## Compare runs

RepoDoctor can diff two runs so you can see exactly what a change helped or hurt. The diff is a comparison of reports — **not a new check** — so your 36-check score stays unchanged.

First, save a baseline on `main`:

```sh
git checkout main
repodoctor . -j baseline.json --quiet
```

Then, on your branch, compare against it:

```sh
git checkout my-feature-branch
repodoctor . --baseline baseline.json --diff-markdown diff.md --print-diff
```

`--baseline <file.json>` loads the saved report, `--diff-markdown <file>` writes a Markdown diff, `--diff-json <file>` writes the machine-readable diff, and `--print-diff` prints the terminal diff to stdout (with `--quiet`, only the diff is printed). A positive delta means health improved; a negative one means it regressed.

The generated `diff.md` looks like this (**example only**, abbreviated — your numbers will differ):

```markdown
# RepoDoctor diff

Score improved by 15 points (D → B): fixed 3 checks, broke 0.

**Before → After: 71/100 (D) → 86/100 (B) · +15 points (D → B (+2 grades))**

## Categories

| Category | Before | After | Δ |
| --- | ---: | ---: | ---: |
| docs | 60 | 90 | +30 |
| automation | 74 | 88 | +14 |

## Fixed

- [x] License file — docs (w8)
- [x] Changelog — docs (w4)

## Regressed

- No newly broken checks.

## Changed

| Check | From | To | Before detail | After detail |
| --- | --- | --- | --- | --- |
| — | — | — | No other status changes. | |

---

Generated by [RepoDoctor](https://github.com/Feynman-13/repo-doctor) · base 2026-12-10T09:00:00Z → head 2026-12-12T09:00:00Z.
```

`--fail-delta N` turns the diff into a CI gate: the command exits `1` when the score improvement is below `N` points (i.e. `delta < N`). Use `--fail-delta 5` to require at least a five-point gain, or `--fail-delta 0` to fail on any regression. Otherwise it exits `0`; fatal errors exit `2`.

In a GitHub Action, pass the baseline as an input and read the `delta`, `fixed` and `broken` outputs:

```yaml
      - name: Run RepoDoctor with a baseline
        id: doctor
        uses: Feynman-13/repo-doctor@v1
        with:
          path: .
          baseline: baseline.json
          fail-delta: 0
      - name: Report the delta
        run: echo "Delta ${{ steps.doctor.outputs.delta }} · fixed ${{ steps.doctor.outputs.fixed }} · broken ${{ steps.doctor.outputs.broken }}"
```

The machine-readable diff (`--diff-json`) has this shape:

```js
{
  base:    { score, grade, generatedAt },
  head:    { score, grade, generatedAt },
  delta,
  gradeDelta,      // e.g. "D → B (+2 grades)"
  categories: [{ name, baseScore, headScore, delta }],
  fixed:   [{ id, title, category, weight }],
  broken:  [{ id, title, category, weight }],
  changed: [{ id, title, category, from, to, baseDetail, headDetail }],
  unchanged,       // number of checks with no status change
  summary          // e.g. "Score improved by 12 points (D → B): fixed 3 checks, broke 5."
}
```

## Output formats

| Format | Flag | What you get |
| --- | --- | --- |
| Terminal | (default) | Compact boxed summary with category bars and top fixes |
| HTML | `-o report.html` | One self-contained file: gauge, bars, check chips, printable |
| Markdown | `-m report.md` | README-ready score table and fix checklist |
| JSON | `-j data.json` | Full machine-readable report for CI and dashboards |
| SVG badge | `-b badge.svg` | Flat `RepoDoctor: A (91/100)` badge, colored by grade |

Extra control:

- `--fail-under N` — exit `1` when the score is below `N` (use it as a CI gate). Otherwise exit `0`; fatal errors exit `2`.
- `--category docs,testing` — limit the run to selected categories.
- `--token T` — a GitHub token for private repos or a higher API rate limit.
- `--fix <dir>` / `--fix-dry-run` — generate missing files from templates, or preview them without writing (`--fix-dry-run` alone previews the checked local directory).
- `--baseline <file.json>` / `--diff-markdown <file>` / `--diff-json <file>` / `--print-diff` / `--fail-delta N` — compare this run with a saved baseline; see [Compare runs](#compare-runs).
- `--sarif <path>` — write a SARIF 2.1.0 report of all checks for GitHub code scanning (fail=error, warn=warning, pass/skip/info=none); no file is written by default:

  ```sh
  npx repodoctor@latest . --sarif repodoctor.sarif
  ```

Prefer a browser? Run the checker online, no install required: **<https://feynman-13.github.io/repo-doctor/online.html>**

## Check catalog

IDs and weights are stable in v1. `skip` means a signal did not apply (for example, branch protection outside GitHub) and is excluded from scoring.

| ID | Category | What it checks | Weight |
| --- | --- | --- | --- |
| `readme` | docs | README exists, is ≥400 chars, and has heading + install + usage signals | 10 |
| `license` | docs | A `LICENSE*` file exists (absent = fail) | 8 |
| `contributing` | docs | A `CONTRIBUTING*` file exists | 5 |
| `code_of_conduct` | docs | A `CODE_OF_CONDUCT*` file exists | 4 |
| `security_policy` | docs | A `SECURITY*` file exists | 4 |
| `changelog` | docs | A `CHANGELOG*` file exists | 4 |
| `docs_dir` | docs | A `docs/` or `documentation/` folder with at least one file | 3 |
| `badges` | docs | README contains a badge (`![` or shields.io) | 2 |
| `ci_workflow` | automation | `.github/workflows/*` is present and non-empty | 10 |
| `ci_matrix` | automation | A workflow uses a `matrix:` strategy | 4 |
| `branch_protection` | automation | Branch protection is enabled (GitHub only; skipped locally) | 5 |
| `releases` | automation | At least one release or tag exists | 5 |
| `dependabot` | automation | `.github/dependabot.yml` exists | 3 |
| `test_dir` | testing | A `test/`, `tests/`, or `spec/` directory exists | 8 |
| `test_script` | testing | `package.json` has a `test` script | 6 |
| `coverage_config` | testing | A coverage/nyc/c8 or jest/vitest config is present | 3 |
| `test_ratio` | testing | Test files ÷ source files ≥ 0.1 (skipped if no source detected) | 4 |
| `lockfile` | dependencies | A recognized lockfile is present (npm, yarn, pnpm, Gemfile, Cargo, poetry) | 6 |
| `dep_count` | dependencies | Dependency count ≤ 20 (warn ≤ 50, fail > 50) | 5 |
| `package_metadata` | dependencies | `name`, `version`, `description`, and `repository` are all set | 4 |
| `secret_scan` | security | Scans collected text for common secret patterns; matches are redacted | 8 |
| `gitignore_env` | security | `.gitignore` covers `.env`, `node_modules`, and `dist`/`build` | 4 |
| `activity` | activity | Newest commit within 90 days (warn ≤ 180 days) | 6 |
| `bus_factor` | activity | Distinct authors plus `Co-authored-by` trailers: ≥3 pass, 2 warn, 1 fail | 5 |
| `issue_health` | activity | Closed ÷ (closed + open) issues ≥ 0.6 (GitHub only) | 4 |
| `large_files` | hygiene | No tracked file >1 MB (warn 1–5 MB, fail >5 MB) | 3 |
| `todo_density` | hygiene | TODO/FIXME per 1,000 lines < 1 (warn < 3) | 2 |
| `editorconfig` | hygiene | A `.editorconfig` file exists | 2 |
| `python_manifest` | dependencies | Python dependency manifest is present | 3 |
| `python_venv_ignored` | hygiene | Python virtual environment directory is git-ignored | 2 |
| `go_module` | dependencies | Go module file (`go.mod`) is present | 3 |
| `go_format_in_ci` | automation | CI runs a Go formatting check (`gofmt`) | 2 |
| `rust_manifest` | dependencies | Rust manifest (`Cargo.toml`) is present | 3 |
| `rust_format_in_ci` | automation | CI runs a Rust formatting check (`cargo fmt`) | 2 |
| `java_build_file` | dependencies | Java build file (`pom.xml` or `build.gradle`) is present | 3 |
| `java_wrapper` | automation | Maven or Gradle wrapper is present | 2 |

## How scoring works

Every check resolves to a status:

- `pass` = **1** point
- `warn` = **0.6** points
- `fail` = **0** points
- `skip` / `info` = excluded from the denominator entirely

Each check carries a weight, so the score is the weighted average of applicable checks, rounded to the nearest integer on a 0–100 scale. Categories are weighted differently, which is why documentation and automation count for more than hygiene.

| Score | Grade |
| --- | --- |
| ≥ 90 | A |
| ≥ 80 | B |
| ≥ 70 | C |
| ≥ 60 | D |
| < 60 | F |

Recommendations show the highest-impact failures and warnings (top 8, by weighted impact), each paired with a concrete fix.

## GitHub Action

```yaml
name: Repo health
on: [push, pull_request]

jobs:
  doctor:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Run RepoDoctor
        id: doctor
        uses: Feynman-13/repo-doctor@v1
        with:
          repo: ''                       # '' = analyze the local workspace
          path: .
          token: ${{ secrets.GITHUB_TOKEN }}
          html: repodoctor.html
          markdown: report.md
          badge: badge.svg
          fail-under: 70

      - name: Report score
        run: echo "Score ${{ steps.doctor.outputs.score }} — grade ${{ steps.doctor.outputs.grade }}"
```

Action inputs: `repo`, `path`, `token`, `html`, `markdown`, `badge`, `fail-under`, `fix`, plus `baseline`, `diff-markdown`, `diff-json`, and `fail-delta` for comparing runs.
Action outputs: `score`, `grade`, `report`, plus `delta`, `fixed`, and `broken` when a baseline is supplied. The full Markdown checkup — and the baseline diff when configured — is also appended to the workflow job summary automatically, so no extra upload step is needed.

To upload SARIF results to GitHub code scanning, add a separate upload step (for example `github/codeql-action/upload-sarif`) after the checkup; RepoDoctor does not upload SARIF automatically.

## What we deliberately don't do

- **No secret exfiltration.** The secret check scans collected text locally, redacts matches in the report, and never uploads or transmits what it finds.
- **No fake scores.** Numbers come from real repository signals. Examples in these docs are labeled and are not claims about any project.
- **No forced network calls in local mode.** Pointing RepoDoctor at `.` works offline; the network is only used when you ask it to check an `owner/repo` target.
- **No dependencies.** It runs on stock Node.js 18+ with no npm packages to install at runtime.

## FAQ

**Does it work with private repositories?**
Local mode needs no token — just point it at a clone. To check a private repo by `owner/repo`, pass `--token` with a personal access token that can read that repository. In the Action, `secrets.GITHUB_TOKEN` covers the current repo.

**What about GitHub API rate limits?**
Unauthenticated requests are limited per IP (typically 60 per hour). Supply `--token` to raise that limit. The online checker shows a clear message if GitHub responds with `403`.

**Which languages are supported?**
The checks are language-agnostic for docs, automation, hygiene, and security. Language byte counts and lockfile/dependency checks recognize common ecosystems (npm/yarn/pnpm, Ruby, Rust, Python) through file extensions and known filenames.

**Why exactly 36 checks?**
It is a focused set, not an exhaustive one: enough signal across seven categories to surface real gaps without drowning you in noise. Every check maps to an actionable fix, and new checks can be added without changing the scoring model.

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Feynman-13.

