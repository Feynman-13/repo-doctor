# Contributing to {{NAME}}

Thanks for helping improve {{NAME}}. This document explains how to get set up and how to propose changes.

## Getting started

1. Fork the repository at `https://github.com/{{OWNER}}/{{REPO}}`.
2. Clone your fork and create a branch: `git checkout -b my-change`.
3. Install dependencies with `npm install` (Node.js 18 or newer).
4. Run the test suite before and after your change: `node --test tests/*.test.js`.

## Making a change

- Keep each pull request focused on one idea.
- Add or update tests for any behavior you change.
- Follow the existing style; `.editorconfig` documents the basics.
- Update the README or docs when you change public behavior.

## Commit messages

Use a short imperative summary, for example `fix: handle empty input` or `feat: add CSV export`. Explain the *why* in the commit body when it is not obvious.

## Pull requests

- Describe what changed and why, and link any related issue.
- Make sure CI is green and the diff contains no generated files or secrets.
- Be responsive to review feedback; maintainers aim to reply within a week.

## Reporting bugs

Open an issue with the version, your environment, the steps to reproduce, and what you expected. Please search existing issues first.

## Code of conduct

By participating you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report unacceptable behavior through the repository's private reporting channel.

By contributing, you agree that your contributions are licensed under the project's MIT License.
