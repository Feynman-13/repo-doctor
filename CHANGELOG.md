# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Chinese README (`README.zh-CN.md`) with a full translation of the documentation, linked from the top of `README.md`.

## [1.7.0] - 2026-12-12

Repositories can tune their own checkup without forking RepoDoctor.

### Added

- Local configuration via `.repodoctor.json`, the `repodoctor` field in `package.json`, or `--config <file>` (ignore checks, override weights, and set default thresholds). Ignored checks are reported as `skip`; CLI flags and action inputs take precedence.

## [1.6.0] - 2026-12-12

RepoDoctor results can now be consumed by code-scanning tooling.

### Added

- SARIF 2.1.0 output via `--sarif <path>` for code-scanning integration, with stable per-check fingerprints and `fail`/`warn` mapped to `error`/`warning` levels.
- The GitHub Action accepts a `sarif` input; uploading that file remains an explicit caller step.

## [1.5.0] - 2026-12-12

Bootstrap any repository with one command.

### Added

- **Bootstrap command:** `npx repodoctor@latest init [--force]` creates `.github/workflows/repodoctor.yml` (push/PR on `main`/`master`, `checkout@v4`, `setup-node@v4` with Node.js 22, checkup with HTML/JSON/Markdown outputs and `--no-color`, baseline comparison only when `docs/baseline.json` is absent, `upload-artifact@v4`) and inserts a RepoDoctor badge plus a `Checkup:` line (`npx repodoctor@latest .`) after the first README heading. Existing files are skipped unless `--force`; unexpected arguments exit 2.

## [1.4.0] - 2026-12-12

Bus-factor scoring now recognizes `Co-authored-by:` trailers.

### Added

- Local git history and GitHub commit messages are scanned for `Co-authored-by: Name <email>` trailers; those names count as distinct contributors alongside the git author.
- Tests cover both a synthetic context and a real temporary git repository with two co-authored commits.

### Changed

- The passing detail now reads "N distinct authors and co-authors" rather than only counting commit authors.

## [1.3.0] - 2026-12-12

The GitHub Action now writes its full checkup into the workflow job summary.

### Added

- The Action appends the same Markdown report shown by `report.md` to `$GITHUB_STEP_SUMMARY`, including the baseline comparison when `baseline` is configured. Opening a workflow run now shows the checks, score, grade, fix checklist and category table without downloading an artifact.

### Changed

- `action.yml` description now correctly says 36 checks instead of the pre-v1.2.0 count of 28.

## [1.2.0] - 2026-12-12

Ecosystem-aware checks for Python, Go, Rust, and Java projects. See [issue #3](https://github.com/Feynman-13/repo-doctor/issues/3).

### Added

- **Language gating:** the new ecosystem checks activate only when that language is present in the repository; otherwise they are skipped and excluded from scoring, so a repository that does not use the language keeps the same score.
- **`python_manifest`** — dependencies (weight 3): Python dependency manifest is present.
- **`python_venv_ignored`** — hygiene (weight 2): Python virtual environment directory is git-ignored.
- **`go_module`** — dependencies (weight 3): Go module file is present.
- **`go_format_in_ci`** — automation (weight 2): CI runs a Go formatting check.
- **`rust_manifest`** — dependencies (weight 3): Rust manifest is present.
- **`rust_format_in_ci`** — automation (weight 2): CI runs a Rust formatting check.
- **`java_build_file`** — dependencies (weight 3): Java build file is present.
- **`java_wrapper`** — automation (weight 2): Maven or Gradle wrapper is present.

## [1.1.0] - 2026-12-12

Adds baseline comparison so you can see exactly what a change improved or regressed between two runs. See [issue #2](https://github.com/Feynman-13/repo-doctor/issues/2).

### Added

- **Baseline diff:** compare the current run with a saved JSON report — score and grade deltas, per-category deltas, and the checks that were fixed, broken, changed, or unchanged. The diff compares runs; it is not a new check.
- **New CLI flags:** `--baseline <file.json>` loads a saved report, `--diff-markdown <file>` and `--diff-json <file>` write the diff, `--print-diff` prints the Markdown diff to stdout, and `--fail-delta N` fails a build when the score improvement is below `N` points.
- **New Action inputs:** `baseline`, `diff-markdown`, `diff-json`, and `fail-delta`.
- **New Action outputs:** `delta`, `fixed`, and `broken`.

## [1.0.0] - 2026-12-12

First public release. RepoDoctor checks any Git repository in one command and returns an honest, actionable health report.

### Added

- **28 weighted checks across 7 categories** (docs, automation, testing, dependencies, security, activity, hygiene), each resolving to `pass`, `warn`, `fail`, or `skip`, with a 0–100 score and an A–F grade.
- **Four report outputs** — terminal, HTML (self-contained and printable), Markdown, and JSON — plus a flat SVG grade badge.
- **Fix generator** with `--fix <dir>` and `--fix-dry-run`: suggests concrete files and commands, never overwrites existing files, and supports a no-write preview.
- **GitHub Action** (`Feynman-13/repo-doctor@v1`) with `score`, `grade`, and `report` outputs and a `fail-under` gate.
- **Online checker** at <https://feynman-13.github.io/repo-doctor/online.html>, running the same checks in the browser with no install.
- Local and public-GitHub targets, `--category` filtering, and an `--fail-under N` CI gate.

### The 28 checks in 1.0.0

- **docs (8):** `readme` (10), `license` (8), `contributing` (5), `code_of_conduct` (4), `security_policy` (4), `changelog` (4), `docs_dir` (3), `badges` (2).
- **automation (5):** `ci_workflow` (10), `ci_matrix` (4), `branch_protection` (5), `releases` (5), `dependabot` (3).
- **testing (4):** `test_dir` (8), `test_script` (6), `coverage_config` (3), `test_ratio` (4).
- **dependencies (3):** `lockfile` (6), `dep_count` (5), `package_metadata` (4).
- **security (2):** `secret_scan` (8), `gitignore_env` (4).
- **activity (3):** `activity` (6), `bus_factor` (5), `issue_health` (4).
- **hygiene (3):** `large_files` (3), `todo_density` (2), `editorconfig` (2).

[Unreleased]: https://github.com/Feynman-13/repo-doctor/compare/v1.2.0...HEAD
[1.2.0]: https://github.com/Feynman-13/repo-doctor/releases/tag/v1.2.0
[1.1.0]: https://github.com/Feynman-13/repo-doctor/releases/tag/v1.1.0
[1.0.0]: https://github.com/Feynman-13/repo-doctor/releases/tag/v1.0.0
