# Security Policy

## Reporting a vulnerability

Please report security issues **privately** through GitHub's private vulnerability reporting on this repository:

**<https://github.com/Feynman-13/repo-doctor/security/advisories/new>**

Use the "Report a vulnerability" form rather than a public issue so details stay confidential until a fix is available. If that form is unavailable, contact the maintainer privately through GitHub before disclosing anything publicly.

## Scope

The following are in scope:

- The CLI (`bin/repodoctor.js`) and its argument handling.
- Core library code in `lib/` (collection, checks, scoring, reporting, fix generation), including the secret scan and its redaction behavior.
- The GitHub Action (`action.yml`) and the workflows that use it.
- The browser checker (`docs/online.html`) and generated browser bundle (`docs/repodoctor.browser.js`), including how it handles GitHub API responses and rendered text.
- Report output escaping across terminal, HTML, Markdown, JSON, and SVG badge formats.

Out of scope: vulnerabilities in third-party services GitHub hosts, issues that require the user to voluntarily hand over credentials, and repositories that RepoDoctor merely analyzes (report those to the repository owner).

## What to include in a report

- A clear description of the issue and its impact.
- Steps to reproduce, ideally with a minimal example.
- Affected version(s) and environment (Node.js version, local vs. GitHub mode).
- Any suggested fix, if you have one.

**Please do not include real secrets in your report.** Redact tokens, API keys, passwords, and private repository contents; use placeholders or synthetic values in proof-of-concept examples. Reports containing live credentials cannot be acted on safely and may need to be discarded.

## Response expectations

- We aim to acknowledge a report within **5 business days**.
- We will investigate, confirm, and determine severity, then work on a fix. For confirmed vulnerabilities we aim to ship a patch within **30 days**, depending on complexity.
- We will coordinate disclosure timing with you and credit you in the advisory if you wish.
- If a report is out of scope or not a security issue, we will explain why.
