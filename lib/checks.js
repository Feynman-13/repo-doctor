'use strict';

// Pure, dependency-free check engine. Safe to evaluate in a browser shim.

function listFiles(ctx) {
  return Array.isArray(ctx.files) ? ctx.files : [];
}

function listTree(ctx) {
  if (Array.isArray(ctx.tree) && ctx.tree.length) return ctx.tree;
  return listFiles(ctx).map((f) => f.path).filter(Boolean);
}

function findFile(ctx, test) {
  return listFiles(ctx).find((f) => test(f.path)) || null;
}

function textOf(ctx, test) {
  const f = findFile(ctx, test);
  return f && typeof f.content === 'string' ? f.content : '';
}

function hasTreePath(ctx, test) {
  return listTree(ctx).some((p) => typeof p === 'string' && test(p));
}

// All known paths: the tree is authoritative, with collected files as a
// fallback/supplement so synthetic or truncated contexts still detect files.
function pathsOf(ctx) {
  const out = [];
  const seen = new Set();
  for (const p of listTree(ctx)) {
    if (typeof p === 'string' && !seen.has(p)) { seen.add(p); out.push(p); }
  }
  for (const f of listFiles(ctx)) {
    if (f && typeof f.path === 'string' && !seen.has(f.path)) { seen.add(f.path); out.push(f.path); }
  }
  return out;
}

function findPath(ctx, test) {
  return pathsOf(ctx).find((p) => test(p)) || null;
}

function hasLanguage(ctx, test) {
  return pathsOf(ctx).some((p) => test(p));
}

function workflowText(ctx) {
  const parts = [];
  for (const w of (Array.isArray(ctx.ciWorkflows) ? ctx.ciWorkflows : [])) {
    if (w && typeof w.content === 'string') parts.push(w.content);
  }
  for (const f of listFiles(ctx)) {
    if (f && /^\.github\/workflows\/.+\.ya?ml$/i.test(f.path) && typeof f.content === 'string') {
      parts.push(f.content);
    }
  }
  return parts.join('\n');
}

function clip(value, max) {
  const limit = max || 180;
  const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

function fixTemplate(title, template) {
  const name = String(template).replace(/\.tpl$/i, '');
  return { title, template: `${name}.tpl` };
}

function fixCommand(title, command) {
  return { title, command };
}

function fixUrl(title, url) {
  return { title, url };
}

function make(def, status, detail, value, fix) {
  const out = {
    id: def.id,
    title: def.title,
    category: def.category,
    weight: def.weight,
    severity: def.severity,
    status,
    detail: clip(detail),
    value: value === undefined ? null : value
  };
  if (fix && (status === 'fail' || status === 'warn')) out.fix = fix;
  return out;
}

function isGithubContext(ctx) {
  return ctx.source !== 'local' && !!ctx.github && typeof ctx.github === 'object';
}

function nowMs(ctx) {
  if (ctx && ctx.now != null) {
    const parsed = new Date(ctx.now).getTime();
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

const SECRET_PATTERNS = [
  { name: 'GitHub personal token', re: /ghp_[A-Za-z0-9]{20,}/g, mask: 'ghp_***' },
  { name: 'GitHub OAuth token', re: /gho_[A-Za-z0-9]{20,}/g, mask: 'gho_***' },
  { name: 'GitHub fine-grained token', re: /github_pat_[A-Za-z0-9_]{20,}/g, mask: 'github_pat_***' },
  { name: 'AWS access key', re: /AKIA[A-Z0-9]{16}/g, mask: 'AKIA***' },
  { name: 'private key block', re: /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/g, mask: 'PRIVATE KEY***' },
  { name: 'password literal', re: /password\s*=\s*['"][^'"]{4,}['"]/gi, mask: 'password=***' }
];

function redactSecrets(text) {
  let out = String(text == null ? '' : text);
  for (const p of SECRET_PATTERNS) out = out.replace(p.re, p.mask);
  return out;
}

function severityFor(weight) {
  if (weight >= 8) return 'high';
  if (weight >= 4) return 'medium';
  return 'low';
}

function define(id, title, category, weight, run) {
  return { id, title, category, weight, severity: severityFor(weight), run };
}

const README_URL = 'https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-readmes';
const PROTECTION_URL = 'https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches';
const RELEASE_URL = 'https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository';
const CONTRIBUTING_URL = 'https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/setting-guidelines-for-repository-contributors';
const ISSUES_URL = 'https://docs.github.com/en/issues/tracking-your-work-with-issues/about-issues';
const TEST_URL = 'https://nodejs.org/api/test.html';
const ACTIONS_URL = 'https://docs.github.com/en/actions/writing-workflows/quickstart';
const MAVEN_URL = 'https://maven.apache.org/guides/getting-started/maven-in-five-minutes.html';

const CHECKS = [
  define('readme', 'README is complete', 'docs', 10, (ctx) => {
    const f = findFile(ctx, (p) => /^readme([._-]|$)/i.test(p) && !p.includes('/'));
    if (!f) {
      return make(CHECKS[0], 'fail', 'No README found at repository root.', null,
        fixCommand('Create a README', 'printf "# Project\\n\\n## Install\\n\\n## Usage\\n" > README.md'));
    }
    const text = f.content || '';
    const chars = text.length;
    const heading = /^\s*#{1,3}\s+\S/m.test(text);
    const install = /(install|npm\s+i(?:nstall)?|yarn\s+add|pnpm\s+add|setup|getting\s+started)/i.test(text);
    const usage = /(usage|example|quick\s*start|how\s+to|getting\s+started)/i.test(text);
    if (chars >= 400 && heading && install && usage) {
      return make(CHECKS[0], 'pass', `README has heading, install and usage signals (${chars} chars).`, { chars, heading, install, usage });
    }
    const missing = [];
    if (chars < 400) missing.push('at least 400 characters');
    if (!heading) missing.push('a heading');
    if (!install) missing.push('install instructions');
    if (!usage) missing.push('usage guidance');
    return make(CHECKS[0], 'warn', `README is missing ${missing.join(', ')}.`, { chars, heading, install, usage },
      fixUrl('Improve the README', README_URL));
  }),

  define('license', 'LICENSE file exists', 'docs', 8, (ctx) => {
    const f = findFile(ctx, (p) => /^licen[cs]e([._-]|$)/i.test(p));
    if (!f) return make(CHECKS[1], 'fail', 'No LICENSE file found in the repository.', null, fixTemplate('Add a LICENSE', 'LICENSE.tpl'));
    return make(CHECKS[1], 'pass', `License file present: ${f.path}.`, f.path);
  }),

  define('contributing', 'CONTRIBUTING guide exists', 'docs', 5, (ctx) => {
    const f = findFile(ctx, (p) => /(^|\/)contributing([._-]|$)/i.test(p));
    if (!f) return make(CHECKS[2], 'fail', 'No CONTRIBUTING guide found.', null, fixTemplate('Add CONTRIBUTING.md', 'CONTRIBUTING.tpl'));
    return make(CHECKS[2], 'pass', `Contributing guide present: ${f.path}.`, f.path);
  }),

  define('code_of_conduct', 'Code of conduct exists', 'docs', 4, (ctx) => {
    const f = findFile(ctx, (p) => /(^|\/)code[_-]?of[_-]?conduct([._-]|$)/i.test(p));
    if (!f) return make(CHECKS[3], 'fail', 'No code of conduct found.', null, fixTemplate('Add CODE_OF_CONDUCT.md', 'CODE_OF_CONDUCT.tpl'));
    return make(CHECKS[3], 'pass', `Code of conduct present: ${f.path}.`, f.path);
  }),

  define('security_policy', 'Security policy exists', 'docs', 4, (ctx) => {
    const f = findFile(ctx, (p) => /(^|\/)security([._-]|$)/i.test(p));
    if (!f) return make(CHECKS[4], 'fail', 'No SECURITY policy found.', null, fixTemplate('Add SECURITY.md', 'SECURITY.tpl'));
    return make(CHECKS[4], 'pass', `Security policy present: ${f.path}.`, f.path);
  }),

  define('changelog', 'CHANGELOG exists', 'docs', 4, (ctx) => {
    const f = findFile(ctx, (p) => /(^|\/)change[sd]?log([._-]|$)/i.test(p) || /(^|\/)changes([._-]|$)/i.test(p));
    if (!f) return make(CHECKS[5], 'fail', 'No CHANGELOG found.', null, fixTemplate('Add CHANGELOG.md', 'CHANGELOG.tpl'));
    return make(CHECKS[5], 'pass', `Changelog present: ${f.path}.`, f.path);
  }),

  define('docs_dir', 'Documentation directory exists', 'docs', 3, (ctx) => {
    const paths = listTree(ctx).filter((p) => /^(docs|documentation)\/.+/i.test(p));
    if (!paths.length) {
      return make(CHECKS[6], 'fail', 'No docs/ or documentation/ directory with files.', null,
        fixCommand('Create docs directory', 'mkdir -p docs && printf "# Documentation\\n" > docs/index.md'));
    }
    return make(CHECKS[6], 'pass', `Documentation directory has ${paths.length} file(s).`, paths.length);
  }),

  define('badges', 'README has status badges', 'docs', 2, (ctx) => {
    const readme = findFile(ctx, (p) => /^readme([._-]|$)/i.test(p));
    if (!readme) return make(CHECKS[7], 'skip', 'No README available to inspect for badges.', null);
    const text = readme.content || '';
    if (/!\[[^\]]*\]\(|shields\.io/i.test(text)) {
      return make(CHECKS[7], 'pass', 'README contains badge markup.', true);
    }
    return make(CHECKS[7], 'warn', 'README has no badges.', false, fixUrl('Add a badge', 'https://shields.io'));
  }),

  define('ci_workflow', 'CI workflow exists', 'automation', 10, (ctx) => {
    const workflows = (Array.isArray(ctx.ciWorkflows) ? ctx.ciWorkflows : [])
      .concat(listFiles(ctx).filter((f) => /^\.github\/workflows\/.+/i.test(f.path)));
    const seen = new Set();
    const paths = workflows.filter((w) => w && w.path && !seen.has(w.path) && seen.add(w.path));
    const treePaths = listTree(ctx).filter((p) => /^\.github\/workflows\/.+/i.test(p));
    const total = Math.max(paths.length, treePaths.length);
    if (!total) {
      return make(CHECKS[8], 'fail', 'No CI workflow files under .github/workflows/.', null, fixTemplate('Add a CI workflow', 'CI_NODE.tpl'));
    }
    return make(CHECKS[8], 'pass', `${total} CI workflow file(s) found.`, total);
  }),

  define('ci_matrix', 'CI uses a build matrix', 'automation', 4, (ctx) => {
    const workflows = (Array.isArray(ctx.ciWorkflows) ? ctx.ciWorkflows : [])
      .concat(listFiles(ctx).filter((f) => /^\.github\/workflows\/.+/i.test(f.path)));
    if (!workflows.length) return make(CHECKS[9], 'skip', 'No workflow content available to inspect.', null);
    if (workflows.some((w) => /matrix\s*:/.test(w.content || ''))) {
      return make(CHECKS[9], 'pass', 'At least one workflow declares a matrix.', true);
    }
    return make(CHECKS[9], 'warn', 'No workflow uses a matrix strategy.', false,
      fixUrl('Use a matrix strategy', 'https://docs.github.com/en/actions/writing-workflows/choosing-what-your-workflow-does/using-a-matrix-for-your-jobs'));
  }),

  define('branch_protection', 'Branch protection is enabled', 'automation', 5, (ctx) => {
    if (!isGithubContext(ctx) || ctx.github.branchProtection == null) {
      return make(CHECKS[10], 'skip', 'Branch protection status is only available from the GitHub API.', null);
    }
    if (ctx.github.branchProtection === true) {
      return make(CHECKS[10], 'pass', 'Default branch is protected.', true);
    }
    return make(CHECKS[10], 'fail', 'Default branch has no protection rules.', false,
      fixUrl('Protect the default branch', PROTECTION_URL));
  }),

  define('releases', 'At least one release or tag exists', 'automation', 5, (ctx) => {
    const ghReleases = isGithubContext(ctx) ? Number(ctx.github.releases) || 0 : 0;
    const tags = Array.isArray(ctx.tags) ? ctx.tags.length : 0;
    const total = ghReleases + tags;
    if (total > 0) return make(CHECKS[11], 'pass', `${total} release(s) or tag(s) found.`, total);
    return make(CHECKS[11], 'fail', 'No releases or tags published.', 0,
      fixCommand('Create a first tag', 'git tag v1.0.0 && git push --tags'));
  }),

  define('dependabot', 'Dependabot is configured', 'automation', 3, (ctx) => {
    const f = findFile(ctx, (p) => /^\.github\/dependabot\.ya?ml$/i.test(p));
    const exists = f || hasTreePath(ctx, (p) => /^\.github\/dependabot\.ya?ml$/i.test(p));
    if (!exists) {
      return make(CHECKS[12], 'fail', 'No .github/dependabot.yml configuration.', null, fixTemplate('Add Dependabot config', 'DEPENDABOT.tpl'));
    }
    return make(CHECKS[12], 'pass', 'Dependabot configuration present.', f ? f.path : '.github/dependabot.yml');
  }),

  define('test_dir', 'Test directory exists', 'testing', 8, (ctx) => {
    const paths = listTree(ctx).filter((p) => /^(test|tests|spec)\/.+/i.test(p));
    if (!paths.length) {
      return make(CHECKS[13], 'fail', 'No test/, tests/, or spec/ directory found.', null,
        fixCommand('Create a test directory', 'mkdir -p tests'));
    }
    return make(CHECKS[13], 'pass', `Test directory has ${paths.length} file(s).`, paths.length);
  }),

  define('test_script', 'npm test script exists', 'testing', 6, (ctx) => {
    const pkg = ctx.packageInfo;
    if (!pkg || typeof pkg !== 'object') return make(CHECKS[14], 'skip', 'No package.json available.', null);
    const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
    if (scripts.test) return make(CHECKS[14], 'pass', `test script: ${scripts.test}`, scripts.test);
    return make(CHECKS[14], 'fail', 'package.json has no "test" script.', null,
      fixCommand('Add a test script', 'npm pkg set scripts.test="node --test tests/"'));
  }),

  define('coverage_config', 'Coverage tooling is configured', 'testing', 3, (ctx) => {
    const hasConfig = hasTreePath(ctx, (p) => /(^|\/)(jest\.config|vitest\.config|\.nycrc|nyc\.config|c8)(\.|config|$)/i.test(p))
      || listFiles(ctx).some((f) => /(^|\/)(jest\.config|vitest\.config|\.nycrc|nyc\.config|c8)(\.|config|$)/i.test(f.path));
    const pkg = ctx.packageInfo;
    const scripts = pkg && pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
    const scriptSignal = Object.keys(scripts).some((k) => /cover|c8|nyc/i.test(k) || /cover|c8|nyc/i.test(scripts[k] || ''));
    const depSignal = !!(pkg && ((pkg.devDependencies && (pkg.devDependencies.c8 || pkg.devDependencies.nyc))
      || (pkg.dependencies && (pkg.dependencies.c8 || pkg.dependencies.nyc))));
    if (hasConfig || scriptSignal || depSignal) {
      return make(CHECKS[15], 'pass', 'Coverage configuration detected.', { hasConfig, scriptSignal, depSignal });
    }
    return make(CHECKS[15], 'warn', 'No coverage configuration detected.', false,
      fixCommand('Add coverage script', 'npm i -D c8 && npm pkg set scripts.coverage="c8 node --test tests/"'));
  }),

  define('test_ratio', 'Test-to-source file ratio', 'testing', 4, (ctx) => {
    const codeExt = /\.(js|jsx|mjs|cjs|ts|tsx|py|go|rs|java|rb|php|cs|cpp|cc|c|h|hpp|swift|kt|vue|svelte)$/i;
    const isTest = (p) => /(^|\/)(test|tests|spec|specs)\//i.test(p) || /\.(test|spec)\.[^/]+$/i.test(p);
    const paths = listTree(ctx).filter((p) => typeof p === 'string');
    const source = paths.filter((p) => codeExt.test(p) && !isTest(p));
    if (!source.length) return make(CHECKS[16], 'skip', 'No source files detected for ratio.', null);
    const tests = paths.filter((p) => isTest(p) && codeExt.test(p));
    const ratio = tests.length / source.length;
    if (ratio >= 0.1) {
      return make(CHECKS[16], 'pass', `${tests.length} test file(s) for ${source.length} source file(s).`, Number(ratio.toFixed(3)));
    }
    return make(CHECKS[16], 'warn', `Only ${tests.length} test file(s) for ${source.length} source file(s).`, Number(ratio.toFixed(3)),
      fixUrl('Learn about node:test', TEST_URL));
  }),

  define('lockfile', 'Lockfile is committed', 'dependencies', 6, (ctx) => {
    const names = new Set(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'Gemfile.lock', 'Cargo.lock', 'poetry.lock']);
    const found = listTree(ctx).filter((p) => names.has(String(p).split('/').pop()));
    if (found.length) return make(CHECKS[17], 'pass', `Lockfile present: ${found[0]}.`, found[0]);
    return make(CHECKS[17], 'fail', 'No recognized lockfile found.', null,
      fixCommand('Generate a lockfile', 'npm install --package-lock-only'));
  }),

  define('dep_count', 'Dependency count is reasonable', 'dependencies', 5, (ctx) => {
    const pkg = ctx.packageInfo;
    if (!pkg || typeof pkg !== 'object') return make(CHECKS[18], 'skip', 'No package.json available.', null);
    const deps = pkg.dependencies && typeof pkg.dependencies === 'object' ? pkg.dependencies : {};
    const devDeps = pkg.devDependencies && typeof pkg.devDependencies === 'object' ? pkg.devDependencies : {};
    const count = Object.keys(deps).length + Object.keys(devDeps).length;
    if (count <= 20) return make(CHECKS[18], 'pass', `${count} declared dependencies.`, count);
    if (count <= 50) {
      return make(CHECKS[18], 'warn', `${count} declared dependencies; review for unused packages.`, count,
        fixCommand('Audit dependencies', 'npm ls --depth=0'));
    }
    return make(CHECKS[18], 'fail', `${count} declared dependencies exceeds the recommended limit.`, count,
      fixCommand('Prune unused dependencies', 'npm prune && npm dedupe'));
  }),

  define('package_metadata', 'Package metadata is complete', 'dependencies', 4, (ctx) => {
    const pkg = ctx.packageInfo;
    if (!pkg || typeof pkg !== 'object') return make(CHECKS[19], 'skip', 'No package.json available.', null);
    const missing = ['name', 'version', 'description', 'repository'].filter((k) => !pkg[k]);
    if (!missing.length) return make(CHECKS[19], 'pass', 'Name, version, description and repository are set.', true);
    return make(CHECKS[19], 'warn', `Package metadata missing: ${missing.join(', ')}.`, missing,
      fixCommand('Fill package metadata', 'npm pkg set description="..." repository="https://github.com/owner/repo"'));
  }),

  define('secret_scan', 'No exposed credentials in text', 'security', 8, (ctx) => {
    const hits = [];
    for (const f of listFiles(ctx)) {
      const text = typeof f.content === 'string' ? f.content : '';
      for (const p of SECRET_PATTERNS) {
        const matches = text.match(p.re);
        if (matches && matches.length) hits.push({ file: f.path, kind: p.name, count: matches.length });
      }
    }
    if (!hits.length) return make(CHECKS[20], 'pass', 'No credential patterns found in collected text.', 0);
    const kinds = [];
    for (const h of hits) if (kinds.indexOf(h.kind) === -1) kinds.push(h.kind);
    return make(CHECKS[20], 'fail', `Found ${hits.length} credential pattern(s): ${kinds.join(', ')} (values redacted).`,
      hits.map((h) => ({ kind: h.kind, file: h.file, count: h.count })),
      fixUrl('Rotate and purge the credential', 'https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository'));
  }),

  define('gitignore_env', '.gitignore covers common artifacts', 'security', 4, (ctx) => {
    const f = findFile(ctx, (p) => /^\.gitignore$/i.test(p));
    if (!f) {
      return make(CHECKS[21], 'warn', 'No .gitignore found.', null,
        fixCommand('Create a .gitignore', 'printf ".env\\nnode_modules\\ndist\\nbuild\\n" > .gitignore'));
    }
    const text = f.content || '';
    const missing = [];
    if (!/\.env/i.test(text)) missing.push('.env');
    if (!/node_modules/i.test(text)) missing.push('node_modules');
    if (!/(dist|build)/i.test(text)) missing.push('dist/build');
    if (!missing.length) return make(CHECKS[21], 'pass', '.gitignore covers .env, node_modules and build output.', true);
    return make(CHECKS[21], 'warn', `.gitignore misses: ${missing.join(', ')}.`, missing,
      fixCommand('Update .gitignore', 'printf ".env\\nnode_modules\\ndist\\nbuild\\n" >> .gitignore'));
  }),

  define('activity', 'Recent commit activity', 'activity', 6, (ctx) => {
    const dates = (Array.isArray(ctx.commits) ? ctx.commits : [])
      .map((c) => new Date(c && c.date).getTime())
      .filter((n) => Number.isFinite(n));
    if (!dates.length) return make(CHECKS[22], 'skip', 'No commits with valid dates.', null);
    const newest = Math.max.apply(null, dates);
    const days = Math.max(0, Math.floor((nowMs(ctx) - newest) / 86400000));
    if (days <= 90) return make(CHECKS[22], 'pass', `Newest commit is ${days} day(s) old.`, days);
    if (days <= 180) {
      return make(CHECKS[22], 'warn', `Newest commit is ${days} day(s) old.`, days,
        fixUrl('Review repository activity', 'https://docs.github.com/en/repositories/viewing-activity-and-data-for-your-repository/about-insights'));
    }
    return make(CHECKS[22], 'fail', `Newest commit is ${days} day(s) old (over 180).`, days,
      fixUrl('Review repository activity', 'https://docs.github.com/en/repositories/viewing-activity-and-data-for-your-repository/about-insights'));
  }),

  define('bus_factor', 'Multiple contributors', 'activity', 5, (ctx) => {
    const authors = new Set((Array.isArray(ctx.commits) ? ctx.commits : [])
      .map((c) => c && (c.author || c.name))
      .filter((a) => typeof a === 'string' && a.trim()));
    for (const name of Array.isArray(ctx.coAuthors) ? ctx.coAuthors : []) {
      if (typeof name === 'string' && name.trim()) authors.add(name.trim());
    }
    if (!authors.size) return make(CHECKS[23], 'skip', 'No commit authors available.', null);
    const count = authors.size;
    if (count >= 3) return make(CHECKS[23], 'pass', `${count} distinct authors and co-authors.`, count);
    if (count === 2) {
      return make(CHECKS[23], 'warn', 'Only 2 distinct commit authors.', count, fixUrl('Invite contributors', CONTRIBUTING_URL));
    }
    return make(CHECKS[23], 'fail', 'Only 1 commit author.', count, fixUrl('Invite contributors', CONTRIBUTING_URL));
  }),

  define('issue_health', 'Issues are being closed', 'activity', 4, (ctx) => {
    if (!isGithubContext(ctx)) return make(CHECKS[24], 'skip', 'Issue metrics require GitHub data.', null);
    const closed = Number(ctx.github.issuesClosed) || 0;
    const open = Number(ctx.github.issuesOpen) || 0;
    const total = closed + open;
    if (!total) return make(CHECKS[24], 'skip', 'No issue data available.', null);
    const ratio = closed / total;
    if (ratio >= 0.6) return make(CHECKS[24], 'pass', `${closed}/${total} issues closed.`, Number(ratio.toFixed(3)));
    if (ratio >= 0.3) {
      return make(CHECKS[24], 'warn', `${closed}/${total} issues closed.`, Number(ratio.toFixed(3)), fixUrl('Triage open issues', ISSUES_URL));
    }
    return make(CHECKS[24], 'fail', `Only ${closed}/${total} issues closed.`, Number(ratio.toFixed(3)), fixUrl('Triage open issues', ISSUES_URL));
  }),

  define('large_files', 'No oversized tracked files', 'hygiene', 3, (ctx) => {
    const sizes = (Array.isArray(ctx.fileSizes) && ctx.fileSizes.length)
      ? ctx.fileSizes
      : listFiles(ctx).map((f) => ({ path: f.path, size: f.size || (f.content ? f.content.length : 0) }));
    if (!sizes.length) return make(CHECKS[25], 'skip', 'No file size data available.', null);
    let worst = sizes[0];
    for (const entry of sizes) {
      if ((Number(entry.size) || 0) > (Number(worst.size) || 0)) worst = entry;
    }
    const mb = 1024 * 1024;
    const bytes = Number(worst.size) || 0;
    const summary = `${worst.path} is ${(bytes / mb).toFixed(2)} MB.`;
    const fix = fixCommand('Use Git LFS for large assets', 'git lfs install && git lfs track "*.zip"');
    if (bytes <= mb) return make(CHECKS[25], 'pass', `Largest file: ${summary}`, { path: worst.path, bytes });
    if (bytes <= 5 * mb) return make(CHECKS[25], 'warn', `Large tracked file: ${summary}`, { path: worst.path, bytes }, fix);
    return make(CHECKS[25], 'fail', `Oversized tracked file: ${summary}`, { path: worst.path, bytes }, fix);
  }),

  define('todo_density', 'TODO/FIXME density is low', 'hygiene', 2, (ctx) => {
    const codeExt = /\.(js|jsx|mjs|cjs|ts|tsx|py|go|rs|java|rb|php|cs|cpp|cc|c|h|hpp|swift|kt|vue|svelte)$/i;
    const code = listFiles(ctx).filter((f) => codeExt.test(f.path) && typeof f.content === 'string');
    if (!code.length) return make(CHECKS[26], 'skip', 'No code text available.', null);
    let todos = 0;
    let lines = 0;
    for (const f of code) {
      // Count real comment markers, not string literals such as this checker's
      // own /TODO|FIXME/ pattern or documentation tables about the check.
      todos += (f.content.match(/(^\s*(?:\/\/|\/\*|#|<!--)\s*(?:TODO|FIXME)\b)/gim) || []).length;
      lines += f.content.split(/\r?\n/).length;
    }
    if (!lines) return make(CHECKS[26], 'skip', 'Code files are empty.', null);
    const density = (todos * 1000) / lines;
    if (density < 1) return make(CHECKS[26], 'pass', `${todos} TODO/FIXME marker(s) in ${lines} lines.`, Number(density.toFixed(3)));
    if (density < 3) {
      return make(CHECKS[26], 'warn', `${todos} TODO/FIXME marker(s) in ${lines} lines.`, Number(density.toFixed(3)),
        fixCommand('Review TODO markers', 'grep -RInE "TODO|FIXME" --include="*.js" .'));
    }
    return make(CHECKS[26], 'fail', `${todos} TODO/FIXME markers in ${lines} lines.`, Number(density.toFixed(3)),
      fixCommand('Review TODO markers', 'grep -RInE "TODO|FIXME" --include="*.js" .'));
  }),

  define('editorconfig', '.editorconfig exists', 'hygiene', 2, (ctx) => {
    const f = findFile(ctx, (p) => /^\.editorconfig$/i.test(p));
    if (!f) return make(CHECKS[27], 'fail', 'No .editorconfig found.', null, fixTemplate('Add .editorconfig', 'EDITORCONFIG.tpl'));
    return make(CHECKS[27], 'pass', '.editorconfig present.', f.path);
  }),

  // ---- Ecosystem-aware checks (v1.2.0) -------------------------------------
  // Each check is gated on its language being present so unrelated repos keep
  // the same score they had before these checks were added.

  define('python_manifest', 'Python dependency manifest exists', 'dependencies', 3, (ctx) => {
    if (!hasLanguage(ctx, (p) => /\.py$/i.test(p))) {
      return make(CHECKS[28], 'skip', 'No Python source files detected.', null);
    }
    const names = ['pyproject.toml', 'requirements.txt', 'pipfile', 'poetry.lock'];
    const found = findPath(ctx, (p) => names.indexOf(String(p).split('/').pop().toLowerCase()) !== -1);
    if (found) return make(CHECKS[28], 'pass', `Python dependency manifest present: ${found}.`, found);
    return make(CHECKS[28], 'fail', 'No Python dependency manifest found.', null,
      fixCommand('Add a Python dependency manifest', 'pip freeze > requirements.txt'));
  }),

  define('python_venv_ignored', 'Python virtualenv is git-ignored', 'hygiene', 2, (ctx) => {
    if (!hasLanguage(ctx, (p) => /\.py$/i.test(p))) {
      return make(CHECKS[29], 'skip', 'No Python source files detected.', null);
    }
    const text = textOf(ctx, (p) => /^\.gitignore$/i.test(p));
    // A bare ".env" is not a virtualenv pattern; require venv, .venv or env/.
    const pattern = /(?:^|\s)\.?venv(?:\/|$)|(?:^|\s)\.?env\/(?:$|\s)/im;
    if (pattern.test(text)) {
      return make(CHECKS[29], 'pass', '.gitignore covers a Python virtualenv directory.', true);
    }
    return make(CHECKS[29], 'warn', 'No Python virtualenv ignore rule found in .gitignore.', false,
      fixCommand('Ignore the Python virtualenv', 'printf ".venv/\\n" >> .gitignore'));
  }),

  define('go_module', 'Go module has go.mod and go.sum', 'dependencies', 3, (ctx) => {
    if (!hasLanguage(ctx, (p) => /\.go$/i.test(p))) {
      return make(CHECKS[30], 'skip', 'No Go source files detected.', null);
    }
    const isMod = (p) => /(^|\/)go\.mod$/i.test(p);
    const mod = findPath(ctx, isMod);
    if (!mod) {
      return make(CHECKS[30], 'fail', 'No go.mod found for the Go module.', null,
        fixCommand('Initialize a Go module', 'go mod init'));
    }
    const sum = findPath(ctx, (p) => /(^|\/)go\.sum$/i.test(p));
    if (sum) return make(CHECKS[30], 'pass', 'go.mod and go.sum are present.', { goMod: mod, goSum: sum });
    const modText = textOf(ctx, isMod);
    const hasDeps = /^\s*require\b/m.test(modText) || /\brequire\s+[A-Za-z0-9.-]+\.[A-Za-z]{2,}\//.test(modText);
    const detail = hasDeps
      ? 'go.sum is missing although go.mod declares dependencies.'
      : 'go.sum is missing; no dependencies are declared in go.mod.';
    return make(CHECKS[30], 'warn', detail, { goMod: mod, goSum: null },
      fixCommand('Generate go.sum', 'go mod tidy'));
  }),

  define('go_format_in_ci', 'CI runs gofmt or go vet', 'automation', 2, (ctx) => {
    if (!hasLanguage(ctx, (p) => /\.go$/i.test(p))) {
      return make(CHECKS[31], 'skip', 'No Go source files detected.', null);
    }
    const text = workflowText(ctx);
    if (/gofmt|go\s+(?:fmt|vet)\b/i.test(text)) {
      return make(CHECKS[31], 'pass', 'A CI workflow runs gofmt, go fmt or go vet.', true);
    }
    const fix = fixUrl('Run gofmt in CI (go fmt ./...)', ACTIONS_URL);
    fix.command = 'go fmt ./...';
    return make(CHECKS[31], 'warn', 'No CI workflow runs gofmt, go fmt or go vet.', false, fix);
  }),

  define('rust_manifest', 'Rust crate has Cargo.toml and Cargo.lock', 'dependencies', 3, (ctx) => {
    if (!hasLanguage(ctx, (p) => /\.rs$/i.test(p))) {
      return make(CHECKS[32], 'skip', 'No Rust source files detected.', null);
    }
    const toml = findPath(ctx, (p) => /(^|\/)Cargo\.toml$/i.test(p));
    if (!toml) {
      return make(CHECKS[32], 'fail', 'No Cargo.toml found for the Rust crate.', null,
        fixCommand('Initialize a Rust crate', 'cargo init'));
    }
    const lock = findPath(ctx, (p) => /(^|\/)Cargo\.lock$/i.test(p));
    if (!lock) {
      return make(CHECKS[32], 'warn', 'Cargo.toml is present but Cargo.lock is missing (common for libraries).', false,
        fixCommand('Generate Cargo.lock', 'cargo generate-lockfile'));
    }
    return make(CHECKS[32], 'pass', 'Cargo.toml and Cargo.lock are present.', { cargoToml: toml, cargoLock: lock });
  }),

  define('rust_format_in_ci', 'CI runs cargo fmt or clippy', 'automation', 2, (ctx) => {
    if (!hasLanguage(ctx, (p) => /\.rs$/i.test(p))) {
      return make(CHECKS[33], 'skip', 'No Rust source files detected.', null);
    }
    const text = workflowText(ctx);
    if (/cargo\s+fmt|clippy/i.test(text)) {
      return make(CHECKS[33], 'pass', 'A CI workflow runs cargo fmt or clippy.', true);
    }
    const fix = fixUrl('Run cargo fmt in CI (cargo fmt --check --all)', ACTIONS_URL);
    fix.command = 'cargo fmt --check --all';
    return make(CHECKS[33], 'warn', 'No CI workflow runs cargo fmt or clippy.', false, fix);
  }),

  define('java_build_file', 'Java build file exists', 'dependencies', 3, (ctx) => {
    if (!hasLanguage(ctx, (p) => /\.(java|kt)$/i.test(p))) {
      return make(CHECKS[34], 'skip', 'No Java or Kotlin source files detected.', null);
    }
    const found = findPath(ctx, (p) => /(^|\/)(pom\.xml|build\.gradle(\.kts)?|build\.sbt)$/i.test(p));
    if (found) return make(CHECKS[34], 'pass', `Java build file present: ${found}.`, found);
    return make(CHECKS[34], 'fail', 'No pom.xml, build.gradle, build.gradle.kts or build.sbt found.', null,
      fixUrl('Add a Java build file', MAVEN_URL));
  }),

  define('java_wrapper', 'Java build wrapper is committed', 'automation', 2, (ctx) => {
    if (!hasLanguage(ctx, (p) => /\.(java|kt)$/i.test(p))) {
      return make(CHECKS[35], 'skip', 'No Java or Kotlin source files detected.', null);
    }
    const found = findPath(ctx, (p) => /(^|\/)(mvnw(\.cmd)?|gradlew(\.bat)?)$/i.test(p));
    if (found) return make(CHECKS[35], 'pass', `Build wrapper present: ${found}.`, found);
    return make(CHECKS[35], 'warn', 'No Maven or Gradle wrapper is committed.', null,
      fixCommand('Add a build wrapper (or: gradle wrapper)', 'mvn -N wrapper:wrapper'));
  })
];

function runChecks(ctx) {
  const context = ctx && typeof ctx === 'object' ? ctx : {};
  return CHECKS.map((def) => {
    try {
      return def.run(context);
    } catch (err) {
      const message = err && err.message ? err.message : 'unknown error';
      return make(def, 'skip', `Check could not run: ${message}`, null);
    }
  });
}

module.exports = { CHECKS, runChecks, redactSecrets };
