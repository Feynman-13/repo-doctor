# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Nothing yet.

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

[Unreleased]: https://github.com/Feynman-13/repo-doctor/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/Feynman-13/repo-doctor/releases/tag/v1.0.0
