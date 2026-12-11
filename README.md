# RepoDoctor

> **Give any repository a checkup in one command.**

[![npm version](https://img.shields.io/badge/npm-v1.0.0-blue)](https://www.npmjs.com/package/repo-doctor)
[![Node](https://img.shields.io/badge/node-%3E%3D18-green)](https://nodejs.org/)
[![license](https://img.shields.io/badge/license-MIT-yellow)](LICENSE)
[![CI](https://img.shields.io/badge/CI-workflow-blue)](https://github.com/Feynman-13/repo-doctor/actions/workflows/ci.yml)

RepoDoctor gives any Git repository an honest health report: **28 weighted checks across 7 categories**, rolled into a single **0–100 score** and an **A–F grade**. Every warning and failure comes with the exact file to add or command to run, so you can fix what matters instead of guessing.

It has zero runtime dependencies, runs fully offline on any local clone, and can also check any public GitHub repository by name.

![RepoDoctor landing page](docs/assets/landing-preview.png)

![Generated health report](docs/assets/report-preview.png)

![Browser checker running against a public repository](docs/assets/online-preview.png)

## Quick start

```sh
npm i -g repo-doctor
repodoctor . -o report.html
```

Check a public repository without cloning it, and get Markdown:

```sh
npx repo-doctor facebook/react --markdown report.md
```

Preview the fixes it would generate without writing anything:

```sh
repodoctor . --fix-dry-run
```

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
- `--fix <dir>` / `--fix-dry-run` — generate missing files from templates, or preview them without writing.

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
| `bus_factor` | activity | Distinct commit authors: ≥3 pass, 2 warn, 1 fail | 5 |
| `issue_health` | activity | Closed ÷ (closed + open) issues ≥ 0.6 (GitHub only) | 4 |
| `large_files` | hygiene | No tracked file >1 MB (warn 1–5 MB, fail >5 MB) | 3 |
| `todo_density` | hygiene | TODO/FIXME per 1,000 lines < 1 (warn < 3) | 2 |
| `editorconfig` | hygiene | A `.editorconfig` file exists | 2 |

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

Action inputs: `repo`, `path`, `token`, `html`, `markdown`, `badge`, `fail-under`, `fix`.
Action outputs: `score`, `grade`, `report`.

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

**Why exactly 28 checks?**
It is a focused set, not an exhaustive one: enough signal across seven categories to surface real gaps without drowning you in noise. Every check maps to an actionable fix, and new checks can be added without changing the scoring model.

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Feynman-13.

