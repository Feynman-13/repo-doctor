'use strict';

// RepoDoctor context collector. Zero dependencies, Node 18+.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const MAX_FILES = 400;
const MAX_FILE_BYTES = 200 * 1024;
const API_BASE = 'https://api.github.com';
const RAW_BASE = 'https://raw.githubusercontent.com';

// Directories that never contribute source text or file counts.
const SKIP_DIRS = new Set([
  '.git', 'node_modules', '.svn', '.hg', 'vendor', 'coverage', '.nyc_output',
  '.cache', '.next', '.nuxt', '.gradle', '__pycache__', 'dist', 'build', 'out',
  '.DS_Store', '.idea', '.vscode', 'target', 'bower_components'
]);

// Binary extensions are never read as text.
const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svgz', '.pdf', '.zip',
  '.gz', '.tar', '.tgz', '.bz2', '.7z', '.rar', '.mp3', '.mp4', '.avi',
  '.woff', '.woff2', '.ttf', '.eot', '.otf', '.exe', '.dll', '.so', '.dylib',
  '.class', '.jar', '.wasm', '.pyc', '.db', '.sqlite', '.sqlite3', '.lock'
]);

const LANG_BY_EXT = {
  '.js': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript', '.jsx': 'JavaScript',
  '.ts': 'TypeScript', '.tsx': 'TypeScript', '.py': 'Python', '.go': 'Go',
  '.rs': 'Rust', '.java': 'Java', '.rb': 'Ruby', '.php': 'PHP', '.cs': 'C#',
  '.cpp': 'C++', '.c': 'C', '.h': 'C/C++ Header', '.hpp': 'C++',
  '.swift': 'Swift', '.kt': 'Kotlin', '.scala': 'Scala', '.sh': 'Shell',
  '.html': 'HTML', '.css': 'CSS', '.scss': 'SCSS', '.vue': 'Vue',
  '.svelte': 'Svelte', '.json': 'JSON', '.md': 'Markdown', '.yml': 'YAML',
  '.yaml': 'YAML', '.toml': 'TOML', '.xml': 'XML', '.sql': 'SQL',
  '.r': 'R', '.lua': 'Lua', '.dart': 'Dart', '.ex': 'Elixir', '.exs': 'Elixir'
};

const IMPORTANT_ROOT = /^(readme|license|licence|contributing|code_of_conduct|security|changelog|changes)([._-]|$)/i;
const CONFIG_NAMES = new Set([
  '.gitignore', '.gitattributes', '.editorconfig', '.npmrc', '.nvmrc',
  'package.json', 'action.yml', 'action.yaml', 'dockerfile', 'makefile'
]);
const LOCKFILES = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'gemfile.lock',
  'cargo.lock', 'poetry.lock'
]);

function posix(rel) {
  return rel.split(path.sep).join('/');
}

function lower(rel) {
  return rel.toLowerCase();
}

function isWorkflow(rel) {
  return /^\.github\/workflows\/.+/i.test(rel);
}

function isRootMarkdown(rel) {
  return /^[^/]+\.md$/i.test(rel);
}

function lockfileName(rel) {
  return LOCKFILES.has(lower(rel).split('/').pop());
}

function isImportant(rel) {
  const low = lower(rel);
  const base = low.split('/').pop();
  if (isWorkflow(rel)) return true;
  if (/^\.github\/dependabot\.ya?ml$/.test(low)) return true;
  if (low === '.gitignore' || low === '.editorconfig') return true;
  if (base === 'package.json' || base === 'action.yml' || base === 'action.yaml') return true;
  if (/^[^/]+$/.test(low) && IMPORTANT_ROOT.test(low)) return true;
  if (lockfileName(rel)) return true;
  return false;
}

// Lower rank = collected first when the file cap is reached.
function priority(rel) {
  const low = lower(rel);
  if (isWorkflow(rel)) return 0;
  if (/^readme/i.test(low)) return 1;
  if (/^(license|licence)/i.test(low)) return 2;
  if (isImportant(rel)) return 3;
  if (isRootMarkdown(rel)) return 4;
  return 9;
}

function sortForCollection(a, b) {
  const pa = priority(a.path || a);
  const pb = priority(b.path || b);
  if (pa !== pb) return pa - pb;
  return String(a.path || a).localeCompare(String(b.path || b));
}

function parseRepo(input) {
  if (!input || typeof input !== 'string') return null;
  let s = input.trim();
  let m = s.match(/^(?:https?:\/\/|git@)github\.com[:/]([^/]+)\/([^/#?]+?)(?:\.git)?\/?$/i);
  if (!m) m = s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!m) return null;
  const owner = m[1];
  const repo = m[2].replace(/\.git$/i, '');
  if (!owner || !repo || owner === '.' || repo === '.') return null;
  return { owner, repo, full: `${owner}/${repo}` };
}

function safeExec(args, cwd) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 8000,
      windowsHide: true
    }).trim();
  } catch (_) {
    return null;
  }
}

function baseContext(source) {
  return {
    source,
    name: null,
    owner: null,
    path: null,
    ref: 'main',
    files: [],
    tree: [],
    languages: {},
    commits: [],
    contributors: [],
    ciWorkflows: [],
    packageInfo: null,
    github: null,
    limits: { truncated: false },
    tags: [],
    fileSizes: [],
    durationMs: 0
  };
}

function normalizePackage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    name: raw.name || null,
    version: raw.version || null,
    description: raw.description || null,
    repository: typeof raw.repository === 'string'
      ? raw.repository
      : (raw.repository && raw.repository.url) || null,
    scripts: raw.scripts && typeof raw.scripts === 'object' ? raw.scripts : {},
    dependencies: raw.dependencies && typeof raw.dependencies === 'object' ? raw.dependencies : {},
    devDependencies: raw.devDependencies && typeof raw.devDependencies === 'object' ? raw.devDependencies : {}
  };
}

function nameFromRepository(repoField) {
  if (!repoField || typeof repoField !== 'string') return null;
  const m = repoField.match(/github\.com[:/]([^/]+)\/([^/#?]+?)(?:\.git)?\/?$/i);
  if (!m) return null;
  return { owner: m[1], name: m[2].replace(/\.git$/i, '') };
}

function isTextFile(rel) {
  const low = lower(rel);
  const base = low.split('/').pop();
  if (isImportant(rel) || isRootMarkdown(rel) || LOCKFILES.has(base)) return true;
  const ext = path.extname(low);
  if (!ext) {
    return /^(dockerfile|makefile|license|licence|readme|contributing|changelog|changes|security|code_of_conduct)$/.test(base);
  }
  if (BINARY_EXT.has(ext)) return false;
  return ext.length <= 6;
}

function walkLocal(root) {
  const entries = [];
  const stack = [{ dir: root, rel: '' }];
  let truncated = false;
  while (stack.length) {
    const { dir, rel } = stack.pop();
    let dirents;
    try {
      dirents = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
      continue;
    }
    dirents.sort((a, b) => a.name.localeCompare(b.name));
    for (const d of dirents) {
      if (entries.length >= 6000) { truncated = true; break; }
      const childRel = rel ? `${rel}/${d.name}` : d.name;
      const full = path.join(dir, d.name);
      if (d.isDirectory()) {
        const low = d.name.toLowerCase();
        if (low !== '.github' && (SKIP_DIRS.has(low) || d.name.startsWith('.'))) continue;
        stack.push({ dir: full, rel: childRel });
      } else if (d.isFile()) {
        let size = 0;
        try { size = fs.statSync(full).size; } catch (_) { continue; }
        entries.push({ path: childRel, full, size });
      }
    }
  }
  return { entries, truncated };
}

function languagesFrom(entries) {
  const out = {};
  for (const e of entries) {
    const lang = LANG_BY_EXT[path.extname(lower(e.path))];
    if (lang) out[lang] = (out[lang] || 0) + e.size;
  }
  return out;
}

function parseGitLog(raw) {
  const commits = [];
  if (!raw) return commits;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\x1f');
    if (parts.length >= 5) {
      commits.push({
        hash: parts[0].slice(0, 7),
        author: parts[1] || '',
        email: parts[2] || '',
        date: parts[3] || '',
        message: parts[4] || '',
        files: []
      });
    } else if (commits.length) {
      commits[commits.length - 1].files.push(line.trim());
    }
  }
  return commits.slice(0, 300);
}

// GitHub's `Co-authored-by:` trailers are real attribution even when the git
// author is a single maintainer, so feed them into the bus-factor check.
function coAuthorsFromMessages(messages) {
  const names = new Set();
  const list = Array.isArray(messages) ? messages : [messages];
  const trailer = /^\s*Co-authored-by:\s*([^<\r\n]+?)\s*<[^>\r\n]+>/gim;
  for (const message of list) {
    const text = typeof message === 'string' ? message : '';
    for (const match of text.matchAll(trailer)) {
      const name = match[1].trim();
      if (name) names.add(name);
    }
  }
  return Array.from(names);
}

function contributorsFrom(commits) {
  const counts = new Map();
  for (const c of commits) {
    const name = c.author || 'Unknown';
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([name, commits]) => ({ name, commits }))
    .sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name));
}

function collectLocal(options) {
  const started = Date.now();
  const target = path.resolve(options.path || '.');
  const ctx = baseContext('local');
  ctx.path = target;

  const walked = walkLocal(target);
  ctx.tree = walked.entries.map((e) => e.path).sort();
  ctx.fileSizes = walked.entries.map((e) => ({ path: e.path, size: e.size }));
  ctx.languages = languagesFrom(walked.entries);

  const eligible = walked.entries
    .filter((e) => e.size < MAX_FILE_BYTES && isTextFile(e.path))
    .sort(sortForCollection);
  const cap = Math.max(1, Math.min(Number(options.maxFiles) || MAX_FILES, MAX_FILES));
  const picked = [];
  let rootMd = 0;
  for (const e of eligible) {
    if (isRootMarkdown(e.path) && !isImportant(e.path)) {
      if (rootMd >= 8) continue;
      rootMd += 1;
    }
    picked.push(e);
    if (picked.length >= cap) break;
  }
  ctx.limits.truncated = walked.truncated || eligible.length > picked.length;

  for (const e of picked) {
    let content;
    try { content = fs.readFileSync(e.full, 'utf8'); } catch (_) { continue; }
    ctx.files.push({ path: e.path, size: e.size, content });
    if (isWorkflow(e.path)) ctx.ciWorkflows.push({ path: e.path, content });
  }

  const logRaw = safeExec(
    ['log', '--pretty=format:%H%x1f%an%x1f%ae%x1f%aI%x1f%s', '--name-only', '-n', '300'],
    target
  );
  ctx.commits = parseGitLog(logRaw);
  const bodies = safeExec(['log', '--pretty=format:%B%x00', '-n', '100'], target);
  ctx.coAuthors = coAuthorsFromMessages(bodies ? bodies.split('\0') : []);
  ctx.contributors = contributorsFrom(ctx.commits);
  const branch = safeExec(['rev-parse', '--abbrev-ref', 'HEAD'], target);
  ctx.ref = branch && branch !== 'HEAD' ? branch : 'main';
  const tagsRaw = safeExec(['tag', '--list'], target);
  ctx.tags = tagsRaw ? tagsRaw.split(/\r?\n/).filter(Boolean) : [];
  const remote = safeExec(['remote', 'get-url', 'origin'], target);

  for (const candidate of picked.concat(walked.entries)) {
    if (lower(candidate.path) === 'package.json') {
      let raw;
      try { raw = candidate.full ? fs.readFileSync(candidate.full, 'utf8') : null; } catch (_) { raw = null; }
      if (!raw) {
        const found = ctx.files.find((f) => lower(f.path) === 'package.json');
        raw = found ? found.content : null;
      }
      if (raw) {
        try { ctx.packageInfo = normalizePackage(JSON.parse(raw)); } catch (_) { /* ignore malformed */ }
      }
      break;
    }
  }

  const named = nameFromRepository(ctx.packageInfo && ctx.packageInfo.repository) || nameFromRepository(remote);
  ctx.owner = named ? named.owner : null;
  ctx.name = named ? named.name : path.basename(target);
  ctx.durationMs = Date.now() - started;
  return ctx;
}

// ---- GitHub mode -----------------------------------------------------------

function apiUrl(suffix) {
  return `${API_BASE}${suffix}`;
}

function hasFetch() {
  return typeof globalThis.fetch === 'function';
}

// Returns a Response (including non-2xx) or null. Retries transient failures.
async function request(url, token, opts) {
  if (!hasFetch()) return null;
  const settings = opts || {};
  const headers = {
    'User-Agent': 'repo-doctor/1.0',
    Accept: settings.raw ? 'text/plain; charset=utf-8' : 'application/vnd.github+json'
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res = null;
  const attempts = 3;
  for (let i = 0; i < attempts; i += 1) {
    try {
      res = await globalThis.fetch(url, {
        headers,
        redirect: 'follow',
        signal: AbortSignal.timeout(10000)
      });
      if (res.ok || res.status === 404 || res.status === 401) return res;
      const h = res.headers || {};
      const remaining = h.get ? h.get('x-ratelimit-remaining') : null;
      const reset = Number(h.get ? h.get('x-ratelimit-reset') : NaN);
      const retryAfter = Number(h.get ? h.get('retry-after') : NaN);
      const rateLimited = res.status === 429 || (res.status === 403 && remaining === '0');
      if (rateLimited) {
        const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : (Number.isFinite(reset) ? Math.max(0, reset * 1000 - Date.now()) : 0);
        if (waitMs > 0 && waitMs <= 3000 && i < attempts - 1) {
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        return res;
      }
      if (res.status >= 500 && i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 200 * (i + 1)));
        continue;
      }
      return res;
    } catch (_) {
      if (i === attempts - 1) return null;
      await new Promise((r) => setTimeout(r, 150 * (i + 1)));
    }
  }
  return res;
}

async function getJson(url, token) {
  const res = await request(url, token);
  if (!res || !res.ok) {
    return { data: null, status: res ? res.status : 0, headers: res ? res.headers : null };
  }
  try {
    return { data: await res.json(), status: res.status, headers: res.headers };
  } catch (_) {
    return { data: null, status: res.status, headers: res.headers };
  }
}

async function getText(url, token) {
  const res = await request(url, token, { raw: true });
  if (!res || !res.ok) return null;
  try { return await res.text(); } catch (_) { return null; }
}

function linkCount(headers) {
  if (!headers || !headers.get) return null;
  const link = headers.get('link');
  if (!link) return null;
  const m = link.match(/[?&]page=(\d+)>;\s*rel="last"/);
  return m ? Number(m[1]) : null;
}

function importantPaths(tree) {
  const paths = tree.filter((p) => isImportant(p) || isRootMarkdown(p));
  const ordinaryMd = paths.filter((p) => isRootMarkdown(p) && !isImportant(p)).slice(0, 8);
  const rest = paths.filter((p) => !(isRootMarkdown(p) && !isImportant(p)));
  return rest.concat(ordinaryMd).sort(sortForCollection);
}

function fileCap(maxFiles) {
  const n = Number(maxFiles);
  return Math.max(1, Math.min(Number.isFinite(n) && n > 0 ? n : MAX_FILES, MAX_FILES));
}

async function collectGithub(options, parsed) {
  const started = Date.now();
  const ctx = baseContext('github');
  const owner = parsed.owner;
  const repo = parsed.repo;
  const token = options.token || null;
  const repoPath = `/repos/${owner}/${repo}`;
  ctx.owner = owner;
  ctx.name = repo;

  const repoResult = await getJson(apiUrl(repoPath), token);
  const meta = repoResult.data || {};
  const branch = meta.default_branch || 'main';
  ctx.ref = branch;

  const treeResult = await getJson(apiUrl(`${repoPath}/git/trees/${encodeURIComponent(branch)}?recursive=1`), token);
  const treeData = treeResult.data;
  const tree = treeData && Array.isArray(treeData.tree)
    ? treeData.tree.filter((t) => t && t.type === 'blob' && t.path).map((t) => t.path)
    : [];
  ctx.tree = tree;
  ctx.fileSizes = (treeData && Array.isArray(treeData.tree) ? treeData.tree : [])
    .filter((t) => t && t.type === 'blob' && typeof t.path === 'string' && Number.isFinite(Number(t.size)))
    .map((t) => ({ path: t.path, size: Number(t.size) }));
  ctx.limits.truncated = !!(treeData && treeData.truncated);

  const langResult = await getJson(apiUrl(`${repoPath}/languages`), token);
  if (langResult.data && typeof langResult.data === 'object') ctx.languages = langResult.data;

  const contributorsResult = await getJson(apiUrl(`${repoPath}/contributors?per_page=100`), token);
  const contributorData = Array.isArray(contributorsResult.data) ? contributorsResult.data : [];
  ctx.contributors = contributorData.map((c) => ({
    name: c.login || (c.author && c.author.login) || 'Unknown',
    commits: Number(c.contributions) || 0
  }));
  if (!ctx.contributors.length) ctx.contributors = contributorsFrom(ctx.commits);
  const contributorsCount = linkCount(contributorsResult.headers) || ctx.contributors.length;

  const commitsResult = await getJson(apiUrl(`${repoPath}/commits?per_page=100`), token);
  const commitData = Array.isArray(commitsResult.data) ? commitsResult.data : [];
  ctx.commits = commitData.slice(0, 300).map((c) => ({
    hash: String(c.sha || '').slice(0, 7),
    author: (c.commit && c.commit.author && c.commit.author.name) || (c.author && c.author.login) || 'Unknown',
    email: (c.commit && c.commit.author && c.commit.author.email) || '',
    date: (c.commit && c.commit.author && c.commit.author.date) || '',
    message: String((c.commit && c.commit.message) || '').split('\n')[0],
    files: []
  }));
  ctx.coAuthors = coAuthorsFromMessages(commitData.map((c) => (c.commit && c.commit.message) || ''));
  if (!ctx.contributors.length) ctx.contributors = contributorsFrom(ctx.commits);

  const releasesResult = await getJson(apiUrl(`${repoPath}/releases?per_page=100`), token);
  const releasesCount = Array.isArray(releasesResult.data)
    ? (linkCount(releasesResult.headers) || releasesResult.data.length)
    : 0;

  async function countFrom(query) {
    const r = await getJson(apiUrl(`${repoPath}/${query}`), token);
    if (!Array.isArray(r.data)) return 0;
    const last = linkCount(r.headers);
    return last == null ? r.data.length : last;
  }
  const issuesClosed = await countFrom('issues?state=closed&per_page=1');
  const issuesOpen = await countFrom('issues?state=open&per_page=1');
  const prMerged = await countFrom('pulls?state=closed&per_page=1');
  const prOpen = await countFrom('pulls?state=open&per_page=1');

  const protectionResult = await request(
    apiUrl(`${repoPath}/branches/${encodeURIComponent(branch)}/protection`), token
  );
  let branchProtection = null;
  if (protectionResult) {
    if (protectionResult.status === 404) branchProtection = false;
    else if (protectionResult.ok) branchProtection = true;
  }

  ctx.github = {
    fork: !!meta.fork,
    archived: !!meta.archived,
    stargazers_count: Number(meta.stargazers_count) || 0,
    open_issues_count: Number(meta.open_issues_count) || 0,
    default_branch: branch,
    created_at: meta.created_at || null,
    pushed_at: meta.pushed_at || null,
    license: meta.license ? { spdx_id: meta.license.spdx_id || null } : null,
    topics: Array.isArray(meta.topics) ? meta.topics : [],
    has_issues: meta.has_issues !== false,
    releases: releasesCount,
    workflows: tree.filter(isWorkflow).length,
    issuesClosed,
    issuesOpen,
    prMerged,
    prOpen,
    contributorsCount,
    branchProtection
  };

  const candidates = tree.length ? tree : [
    'README.md', 'README', 'LICENSE', 'LICENSE.md', 'CONTRIBUTING.md',
    'CODE_OF_CONDUCT.md', 'SECURITY.md', 'CHANGELOG.md', '.gitignore',
    '.editorconfig', 'package.json', 'action.yml', '.github/dependabot.yml',
    '.github/workflows/ci.yml'
  ];
  const paths = importantPaths(candidates);
  const cap = fileCap(options.maxFiles);
  const picked = paths.slice(0, cap);
  if (paths.length > picked.length) ctx.limits.truncated = true;

  for (const rel of picked) {
    const encoded = rel.split('/').map(encodeURIComponent).join('/');
    const content = await getText(`${RAW_BASE}/${owner}/${repo}/${branch}/${encoded}`, token);
    if (content == null || content.length > MAX_FILE_BYTES) continue;
    ctx.files.push({ path: rel, size: content.length, content });
    if (isWorkflow(rel)) ctx.ciWorkflows.push({ path: rel, content });
  }

  const pkg = ctx.files.find((f) => lower(f.path) === 'package.json');
  if (pkg) {
    try { ctx.packageInfo = normalizePackage(JSON.parse(pkg.content)); } catch (_) { /* ignore */ }
  }
  ctx.durationMs = Date.now() - started;
  return ctx;
}

async function collectContext(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const parsed = parseRepo(opts.repo);
  if (parsed) {
    try {
      return await collectGithub(opts, parsed);
    } catch (_) {
      // Network-level failure: degrade to whatever local path was supplied.
      return collectLocal(opts);
    }
  }
  return collectLocal(opts);
}

module.exports = { collectContext };
