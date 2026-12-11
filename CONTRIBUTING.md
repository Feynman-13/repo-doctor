# Contributing to RepoDoctor

Thanks for helping make repository health easier to understand. This document covers setup, tests, adding a check, code style, and pull-request etiquette.

## Setup

1. Install **Node.js 18 or newer** (the CI matrix covers 18, 20, and 22).
2. Clone the repository and enter it:

   ```sh
   git clone https://github.com/Feynman-13/repo-doctor.git
   cd repo-doctor
   ```

3. There are **no runtime dependencies** to install. The tool runs on stock Node.js.

A quick smoke test against your own checkout:

```sh
node bin/repodoctor.js .
```

## Tests

Run the full suite with:

```sh
npm test
```

`npm test` invokes explicit test files (`node --test tests/a.test.js ...`). Please **do not** switch it to `node --test tests/`: directory discovery behaves differently on Node 22 and can skip files. If you add a new test file, add it to the explicit list in `package.json`.

## Adding a check

1. **Edit `lib/checks.js`.** Add an entry to the ordered `CHECKS` array:

   ```js
   { id: 'my_check', title: 'My check', category: 'docs',
     weight: 3, severity: 'warn', run(ctx) { /* ... */ } }
   ```

   Use an existing category (`docs`, `automation`, `testing`, `dependencies`, `security`, `activity`, `hygiene`) and a stable, snake_case `id`.

2. **Read from the context object**, built by `lib/collect.js` (`ctx.files`, `ctx.tree`, `ctx.packageInfo`, `ctx.github`, `ctx.commits`, and so on). A missing optional signal should return `skip`, not `fail`.

3. **Return a result** with `{ id, title, category, weight, severity, status, detail, value, fix? }`, where `status` is `pass`, `warn`, `fail`, `skip`, or `info`. Keep `detail` under 180 characters and factual — never invent numbers.

4. **Provide a concrete `fix`** for every `warn` and `fail`: a `template` for a missing file, a `command` for a generated action, or a `url` for a GitHub settings page.

5. **Add tests** in `tests/` covering pass, warn, fail, and skip paths with small hand-built contexts. Update the explicit test list in `package.json` if you created a new file.

6. **Regenerate the browser build** after any `lib/` change:

   ```sh
   node scripts/build-browser.js
   ```

7. **Update the docs:** add the check to the catalog table in `README.md` and note it in `CHANGELOG.md`.

## Style

- CommonJS modules, Node.js 18+ syntax, no new npm dependencies.
- No network calls except GitHub public REST during collection and the web view. Never shell out with unescaped user input.
- Escape user-controlled text in every renderer; redact secret-pattern matches in reports.
- Small, focused functions and descriptive names. Prefer clarity over cleverness.

## Pull-request etiquette

- Keep each PR focused on one change, and explain the motivation in the description.
- Run `npm test` before opening the PR and make sure it passes on all supported Node versions.
- Update documentation when behavior changes, including `CHANGELOG.md`.
- Do not commit credentials, tokens, or unrelated generated artifacts.
- Review feedback in good faith; be specific and respectful when reviewing others' work.

Please report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in a public issue.
