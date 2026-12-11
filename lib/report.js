'use strict';

/**
 * RepoDoctor output renderers.
 * Pure string functions: zero dependencies, no I/O, no runtime globals.
 */

const CATEGORY_ORDER = ['docs', 'automation', 'testing', 'dependencies', 'security', 'activity', 'hygiene'];

const STATUS_META = {
  pass: { symbol: '✓', label: 'pass', cls: 'pass', ansi: '32' },
  warn: { symbol: '!', label: 'warn', cls: 'warn', ansi: '33' },
  fail: { symbol: '✗', label: 'fail', cls: 'fail', ansi: '31' },
  skip: { symbol: '–', label: 'skip', cls: 'skip', ansi: '90' },
  info: { symbol: '·', label: 'info', cls: 'info', ansi: '36' }
};

const A = { bold: '1', dim: '2', green: '32', yellow: '33', red: '31', cyan: '36', gray: '90' };

/* ---------- small shared helpers ---------- */

function escXml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escMd(value) {
  // README-ready: neutralise raw HTML as well as Markdown table syntax.
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/`/g, '\\`')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ');
}

function clampScore(n) {
  const v = Number(n);
  if (!isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

function normalizeGrade(grade, score) {
  const g = String(grade || '').trim().toUpperCase();
  if (/^[A-F]$/.test(g)) return g;
  const s = clampScore(score);
  if (s >= 90) return 'A';
  if (s >= 80) return 'B';
  if (s >= 70) return 'C';
  if (s >= 60) return 'D';
  return 'F';
}

function gradeColor(grade) {
  switch (normalizeGrade(grade, 90)) {
    case 'A': return '#2e9e5b';
    case 'B': return '#6ba524';
    case 'C': return '#c99700';
    case 'D': return '#e0663a';
    case 'F': return '#d33b3b';
    default: return '#64748b';
  }
}

function gradeAnsi(grade) {
  switch (normalizeGrade(grade, 90)) {
    case 'A': return A.green;
    case 'B': return A.green;
    case 'C': return A.yellow;
    default: return A.red;
  }
}

function statusOf(check) {
  const s = String((check && check.status) || '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(STATUS_META, s) ? s : 'info';
}

function categoriesOf(report) {
  const raw = (report && Array.isArray(report.categories)) ? report.categories : [];
  const byName = {};
  raw.forEach(function (c) { if (c && c.name) byName[c.name] = c; });
  const ordered = CATEGORY_ORDER.filter(function (n) { return !!byName[n]; }).map(function (n) { return byName[n]; });
  raw.forEach(function (c) {
    if (c && c.name && CATEGORY_ORDER.indexOf(c.name) === -1) ordered.push(c);
  });
  if (!ordered.length) {
    return CATEGORY_ORDER.map(function (n) { return { name: n, score: 0, weight: 0 }; });
  }
  return ordered;
}

function checksOf(report) {
  return (report && Array.isArray(report.checks)) ? report.checks : [];
}

function recommendationsOf(report) {
  return (report && Array.isArray(report.recommendations)) ? report.recommendations : [];
}

function targetOf(report, ownerOverride, nameOverride) {
  const meta = (report && report.meta) || {};
  const owner = ownerOverride || meta.owner || null;
  const name = nameOverride || meta.name || 'repository';
  return { owner: owner, name: name, label: owner ? owner + '/' + name : String(name) };
}

function short(value, max) {
  const s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

/* ---------- renderTerminal ---------- */

function ansi(code, text, enabled) {
  return enabled && code ? '\x1b[' + code + 'm' + text + '\x1b[0m' : String(text);
}

function renderTerminal(report, options) {
  const opts = options || {};
  const color = opts.color !== false;
  const rep = report || {};
  const meta = rep.meta || {};
  const target = targetOf(rep, opts.owner, opts.name).label;
  const score = clampScore(rep.score);
  const grade = normalizeGrade(rep.grade, score);
  const W = 58;
  const inner = W - 2;
  const out = [];

  function row(text, code) {
    const raw = String(text);
    const pad = Math.max(0, inner - 2 - raw.length);
    return '│ ' + ansi(code, raw, color) + ' '.repeat(pad) + ' │';
  }
  function rule(left, right) {
    return left + '─'.repeat(inner) + right;
  }

  out.push(rule('┌', '┐'));
  out.push(row('RepoDoctor · ' + short(target, inner - 4), A.bold));
  out.push(row('Score ' + score + '/100    Grade ' + grade, gradeAnsi(grade)));
  out.push(rule('└', '┘'));

  out.push('');
  out.push(ansi(A.bold, 'CATEGORIES', color));
  categoriesOf(rep).forEach(function (cat) {
    const pct = clampScore(cat.score);
    const filled = Math.round((pct / 100) * 20);
    const bar = '█'.repeat(filled) + '░'.repeat(20 - filled);
    const weight = (cat.weight == null) ? '' : '  w' + cat.weight;
    out.push('  ' + String(cat.name).padEnd(13) + ansi(gradeAnsi(gradeFromScore(pct)), bar, color) +
      '  ' + String(pct).padStart(3) + '/100' + weight);
  });

  out.push('');
  out.push(ansi(A.bold, 'CHECKS', color));
  const groups = [];
  const index = {};
  checksOf(rep).forEach(function (check) {
    const key = String((check && check.category) || 'other');
    if (!Object.prototype.hasOwnProperty.call(index, key)) {
      index[key] = groups.length;
      groups.push({ name: key, items: [] });
    }
    groups[index[key]].items.push(check);
  });
  groups.forEach(function (group) {
    out.push('  ' + ansi(A.dim, group.name, color));
    group.items.forEach(function (check) {
      const st = STATUS_META[statusOf(check)];
      const symbol = ansi(st.ansi, st.symbol, color);
      const title = short((check && (check.title || check.id)) || 'check', 34);
      const detail = short((check && check.detail) || '', 38);
      out.push('    ' + symbol + ' ' + title.padEnd(36) + ansi(A.dim, detail, color));
    });
  });

  out.push('');
  out.push(ansi(A.bold, 'TOP RECOMMENDATIONS', color));
  const recs = recommendationsOf(rep).slice(0, 5);
  if (!recs.length) {
    out.push('  ' + ansi(A.green, 'Nothing to fix — looking good!', color));
  } else {
    recs.forEach(function (rec, i) {
      const title = short((rec && (rec.title || rec.id)) || 'recommendation', 58);
      out.push('  ' + (i + 1) + '. ' + title + '  (impact ' + ((rec && rec.impact) || 0) + ')');
    });
  }

  out.push('');
  out.push(ansi(A.dim, 'Generated by RepoDoctor · ' + short(meta.generatedAt || '', 24) +
    ' · source: ' + short(meta.source || '', 20), color));
  return out.join('\n');
}

function gradeFromScore(score) {
  const s = clampScore(score);
  if (s >= 90) return 'A';
  if (s >= 80) return 'B';
  if (s >= 70) return 'C';
  if (s >= 60) return 'D';
  return 'F';
}

/* ---------- renderMarkdown ---------- */

function renderMarkdown(report, options) {
  const opts = options || {};
  const rep = report || {};
  const meta = rep.meta || {};
  const target = targetOf(rep, opts.owner, opts.name).label;
  const score = clampScore(rep.score);
  const grade = normalizeGrade(rep.grade, score);
  const L = [];

  L.push('# RepoDoctor report for ' + escMd(target));
  L.push('');
  L.push('**Score: ' + score + '/100 — Grade ' + grade + '**');
  L.push('');

  L.push('## Categories');
  L.push('');
  L.push('| Category | Score | Weight |');
  L.push('| --- | ---: | ---: |');
  categoriesOf(rep).forEach(function (cat) {
    L.push('| ' + escMd(cat.name) + ' | ' + clampScore(cat.score) + ' | ' +
      escMd(cat.weight == null ? '—' : cat.weight) + ' |');
  });
  L.push('');

  L.push('## Checks');
  L.push('');
  L.push('| Status | Check | Category | Detail |');
  L.push('| --- | --- | --- | --- |');
  checksOf(rep).forEach(function (check) {
    const st = STATUS_META[statusOf(check)];
    L.push('| ' + st.symbol + ' ' + st.label + ' | ' + escMd((check && (check.title || check.id)) || '') +
      ' | ' + escMd((check && check.category) || '') + ' | ' + escMd((check && check.detail) || '') + ' |');
  });
  L.push('');

  L.push('## Fix checklist');
  L.push('');
  const recs = recommendationsOf(rep);
  if (!recs.length) {
    L.push('- [x] No recommended fixes — all checks look good.');
  } else {
    recs.forEach(function (rec) {
      let line = '- [ ] ' + escMd((rec && (rec.title || rec.id)) || 'Fix recommended');
      if (rec && rec.detail) line += ' — ' + escMd(rec.detail);
      if (rec && rec.fix && rec.fix.command) line += ' (`' + escMd(rec.fix.command) + '`)';
      if (rec && rec.fix && rec.fix.url) line += ' — ' + escMd(rec.fix.url);
      L.push(line);
    });
  }
  L.push('');

  L.push('---');
  L.push('');
  L.push('Generated by [RepoDoctor](https://github.com/Feynman-13/repo-doctor) on ' +
    escMd(meta.generatedAt || 'unknown') + ' · source: ' + escMd(meta.source || 'unknown') +
    ' · ' + (meta.checksRun || 0) + '/' + (meta.checksTotal || 0) + ' checks run.');
  return L.join('\n');
}

/* ---------- renderHtml ---------- */

function safeHref(url) {
  const s = String(url == null ? '' : url).trim();
  return /^https?:\/\//i.test(s) ? escXml(s) : '#';
}

function gaugeSvg(score, grade) {
  const pct = clampScore(score);
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const dash = (pct / 100) * circumference;
  const color = gradeColor(grade);
  return '<svg class="gauge" viewBox="0 0 120 120" width="132" height="132" role="img" aria-label="Score ' +
    pct + ' out of 100">' +
    '<circle cx="60" cy="60" r="' + radius + '" fill="none" stroke="#e6e9ee" stroke-width="10"></circle>' +
    '<circle cx="60" cy="60" r="' + radius + '" fill="none" stroke="' + color +
    '" stroke-width="10" stroke-linecap="round" stroke-dasharray="' + dash.toFixed(1) + ' ' +
    circumference.toFixed(1) + '" transform="rotate(-90 60 60)"></circle>' +
    '<text x="60" y="59" text-anchor="middle" class="gauge-score">' + pct + '</text>' +
    '<text x="60" y="79" text-anchor="middle" class="gauge-sub">/ 100</text>' +
    '</svg>';
}

const HTML_CSS = [
  ':root{--ink:#1b2333;--muted:#5c6b7f;--line:#e2e8f0;--bg:#f6f8fb;--card:#fff;--pass:#2e9e5b;--warn:#c99700;--fail:#d33b3b;--skip:#8a94a6;--info:#2f80c9}',
  '*{box-sizing:border-box}',
  'html,body{margin:0;padding:0}',
  'body{background:var(--bg);color:var(--ink);font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}',
  '.wrap{max-width:960px;margin:0 auto;padding:32px 20px 56px}',
  'header.top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;margin-bottom:24px}',
  '.brand{font-weight:800;font-size:20px;letter-spacing:-.02em}',
  '.brand small{display:block;font-weight:500;font-size:12px;color:var(--muted);letter-spacing:0}',
  '.target{font-size:13px;color:var(--muted);word-break:break-all}',
  '.hero{display:flex;flex-wrap:wrap;gap:24px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:24px;box-shadow:0 2px 12px rgba(20,30,50,.04)}',
  '.gauge{flex:0 0 auto}',
  '.gauge-score{font-size:30px;font-weight:800;fill:var(--ink)}',
  '.gauge-sub{font-size:11px;fill:var(--muted)}',
  '.hero-copy{flex:1 1 260px;min-width:220px}',
  '.hero-copy h1{margin:0 0 4px;font-size:24px;letter-spacing:-.02em;word-break:break-word}',
  '.score-line{font-size:17px;font-weight:700}',
  '.grade{display:inline-block;margin-left:8px;padding:2px 10px;border-radius:999px;color:#fff;font-weight:800;font-size:13px}',
  '.grade-a,.grade-b{background:#2e9e5b}',
  '.grade-c{background:#c99700}',
  '.grade-d,.grade-f{background:#d33b3b}',
  '.subtle{color:var(--muted);font-size:13px}',
  'section{margin-top:28px}',
  'h2{font-size:17px;margin:0 0 12px;letter-spacing:-.01em}',
  '.panel{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px 20px;box-shadow:0 2px 12px rgba(20,30,50,.04)}',
  '.cat{margin-bottom:14px}',
  '.cat:last-child{margin-bottom:0}',
  '.cat-head{display:flex;justify-content:space-between;gap:12px;font-size:13px;margin-bottom:6px}',
  '.cat-head .num{color:var(--muted);font-variant-numeric:tabular-nums}',
  '.track{height:9px;background:#eef1f6;border-radius:99px;overflow:hidden}',
  '.fill{height:100%;border-radius:99px}',
  '.filters{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}',
  '.chip{border:1px solid var(--line);background:#fff;color:var(--muted);border-radius:99px;padding:5px 12px;font:inherit;font-size:12px;cursor:pointer}',
  '.chip.active{background:var(--ink);border-color:var(--ink);color:#fff}',
  '.table-scroll{overflow-x:auto}',
  'table{width:100%;border-collapse:collapse;font-size:13px;min-width:560px}',
  'th,td{text-align:left;padding:9px 10px;border-bottom:1px solid var(--line);vertical-align:top}',
  'th{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}',
  'tbody tr:last-child td{border-bottom:0}',
  'td.detail{color:var(--muted);max-width:430px;word-break:break-word}',
  '.pill{display:inline-block;padding:2px 8px;border-radius:99px;font-size:11px;font-weight:700;white-space:nowrap}',
  '.pill-pass{background:#e6f6ec;color:var(--pass)}',
  '.pill-warn{background:#fbf1d5;color:var(--warn)}',
  '.pill-fail{background:#fdeaea;color:var(--fail)}',
  '.pill-skip{background:#eef1f5;color:var(--skip)}',
  '.pill-info{background:#e7f1fb;color:var(--info)}',
  '.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}',
  '.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}',
  '.card h3{margin:0 0 6px;font-size:15px}',
  '.card p{margin:0 0 10px;color:var(--muted);font-size:13px}',
  '.impact{display:inline-block;font-size:11px;font-weight:700;background:#eef1f5;border-radius:99px;padding:2px 8px}',
  '.card code{display:block;margin-top:10px;background:#0f172a;color:#e2e8f0;padding:8px 10px;border-radius:8px;font-size:12px;overflow-x:auto;white-space:pre-wrap;word-break:break-word}',
  '.card a{color:var(--info);font-size:12px;display:inline-block;margin-top:8px}',
  'footer{margin-top:34px;font-size:12px;color:var(--muted);text-align:center;line-height:1.7}',
  '.hide{display:none!important}',
  '@media(max-width:640px){.wrap{padding:20px 14px 40px}.hero{padding:18px}.hero-copy h1{font-size:20px}th,td{padding:7px 6px}}',
  '@media print{body{background:#fff}.wrap{max-width:none;padding:0}.hero,.panel,.card{box-shadow:none;border-color:#bbb}.filters{display:none!important}.chip{display:none!important}tr{page-break-inside:avoid}*,*::before,*::after{-webkit-print-color-adjust:exact;print-color-adjust:exact}}'
].join('\n');

const FILTER_JS = [
  '(function () {',
  '  var chips = document.querySelectorAll(".chip[data-filter]");',
  '  var rows = document.querySelectorAll("#check-table tbody tr[data-status]");',
  '  function apply(filter) {',
  '    for (var i = 0; i < rows.length; i++) {',
  '      rows[i].classList.toggle("hide", filter !== "all" && rows[i].getAttribute("data-status") !== filter);',
  '    }',
  '    for (var j = 0; j < chips.length; j++) {',
  '      chips[j].classList.toggle("active", chips[j].getAttribute("data-filter") === filter);',
  '    }',
  '  }',
  '  for (var k = 0; k < chips.length; k++) {',
  '    chips[k].addEventListener("click", function () { apply(this.getAttribute("data-filter")); });',
  '  }',
  '})();'
].join('\n');

function renderHtml(report, options) {
  const opts = options || {};
  const rep = report || {};
  const meta = rep.meta || {};
  const target = targetOf(rep, opts.owner, opts.name).label;
  const score = clampScore(rep.score);
  const grade = normalizeGrade(rep.grade, score);
  const H = [];

  H.push('<!DOCTYPE html>');
  H.push('<html lang="en">');
  H.push('<head>');
  H.push('<meta charset="utf-8">');
  H.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
  H.push('<title>' + escXml('RepoDoctor — ' + target) + '</title>');
  H.push('<style>');
  H.push(HTML_CSS);
  H.push('</style>');
  H.push('</head>');
  H.push('<body>');
  H.push('<main class="wrap">');

  H.push('<header class="top">');
  H.push('<div class="brand">RepoDoctor<small>Repository health report</small></div>');
  H.push('<div class="target">' + escXml(target) + '</div>');
  H.push('</header>');

  H.push('<div class="hero">');
  H.push(gaugeSvg(score, grade));
  H.push('<div class="hero-copy">');
  H.push('<h1>' + escXml(target) + '</h1>');
  H.push('<div class="score-line">Score ' + score + '/100 <span class="grade grade-' +
    escXml(grade.toLowerCase()) + '">Grade ' + escXml(grade) + '</span></div>');
  H.push('<div class="subtle">' + (meta.checksRun || 0) + ' of ' + (meta.checksTotal || 0) +
    ' checks run · source: ' + escXml(meta.source || 'unknown') + ' · ' +
    escXml(short(meta.generatedAt || 'unknown', 40)) + '</div>');
  H.push('</div>');
  H.push('</div>');

  H.push('<section aria-labelledby="cat-h">');
  H.push('<h2 id="cat-h">Categories</h2>');
  H.push('<div class="panel">');
  categoriesOf(rep).forEach(function (cat) {
    const pct = clampScore(cat.score);
    H.push('<div class="cat">');
    H.push('<div class="cat-head"><span>' + escXml(cat.name) + '</span><span class="num">' +
      pct + '/100' + (cat.weight == null ? '' : ' · weight ' + escXml(cat.weight)) + '</span></div>');
    H.push('<div class="track"><div class="fill" style="width:' + pct + '%;background:' +
      gradeColor(gradeFromScore(pct)) + '"></div></div>');
    H.push('</div>');
  });
  H.push('</div>');
  H.push('</section>');

  H.push('<section aria-labelledby="check-h">');
  H.push('<h2 id="check-h">Checks</h2>');
  H.push('<div class="panel">');
  H.push('<div class="filters" role="group" aria-label="Filter checks">');
  ['all', 'pass', 'warn', 'fail', 'skip'].forEach(function (f) {
    H.push('<button type="button" class="chip' + (f === 'all' ? ' active' : '') +
      '" data-filter="' + f + '">' + (f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)) + '</button>');
  });
  H.push('</div>');
  H.push('<div class="table-scroll">');
  H.push('<table id="check-table">');
  H.push('<thead><tr><th>Status</th><th>Check</th><th>Category</th><th>Detail</th></tr></thead>');
  H.push('<tbody>');
  checksOf(rep).forEach(function (check) {
    const st = STATUS_META[statusOf(check)];
    H.push('<tr data-status="' + st.cls + '">');
    H.push('<td><span class="pill pill-' + st.cls + '">' + st.symbol + ' ' + st.label + '</span></td>');
    H.push('<td>' + escXml((check && (check.title || check.id)) || '') + '</td>');
    H.push('<td>' + escXml((check && check.category) || '') + '</td>');
    H.push('<td class="detail">' + escXml((check && check.detail) || '') + '</td>');
    H.push('</tr>');
  });
  H.push('</tbody>');
  H.push('</table>');
  H.push('</div>');
  H.push('</div>');
  H.push('</section>');

  H.push('<section aria-labelledby="rec-h">');
  H.push('<h2 id="rec-h">Recommendations</h2>');
  const recs = recommendationsOf(rep);
  if (!recs.length) {
    H.push('<div class="panel subtle">No recommendations — every check looks good.</div>');
  } else {
    H.push('<div class="grid">');
    recs.forEach(function (rec) {
      H.push('<article class="card">');
      H.push('<h3>' + escXml((rec && (rec.title || rec.id)) || 'Recommendation') + '</h3>');
      if (rec && rec.detail) H.push('<p>' + escXml(rec.detail) + '</p>');
      H.push('<span class="impact">Impact ' + escXml(((rec && rec.impact) || 0)) + '</span>');
      if (rec && rec.fix && rec.fix.command) {
        H.push('<code>' + escXml(rec.fix.command) + '</code>');
      }
      if (rec && rec.fix && rec.fix.url) {
        H.push('<a href="' + safeHref(rec.fix.url) + '" rel="noopener noreferrer">More info ↗</a>');
      }
      H.push('</article>');
    });
    H.push('</div>');
  }
  H.push('</section>');

  H.push('<footer>');
  H.push('Generated by <strong>RepoDoctor</strong> · <a href="https://github.com/Feynman-13/repo-doctor">github.com/Feynman-13/repo-doctor</a>');
  H.push('<br>Fully self-contained · no external scripts, fonts, or stylesheets.');
  H.push('</footer>');

  H.push('</main>');
  H.push('<script>');
  H.push(FILTER_JS);
  H.push('</script>');
  H.push('</body>');
  H.push('</html>');
  return H.join('\n');
}

/* ---------- renderBadge ---------- */

function renderBadge(report) {
  const rep = report || {};
  const meta = rep.meta || {};
  const score = clampScore(rep.score);
  const grade = normalizeGrade(rep.grade, score);
  const color = gradeColor(grade);
  const leftText = 'RepoDoctor: ' + grade;
  const rightText = score + '/100';
  const label = 'RepoDoctor: ' + grade + ' (' + score + '/100)';
  const owner = meta.owner;
  const name = meta.name;
  const scope = owner ? owner + '/' + (name || '') : (name || '');
  const fullLabel = scope ? label + ' — ' + scope : label;
  const lw = Math.round(leftText.length * 7 + 14);
  const rw = Math.round(rightText.length * 7 + 14);
  const total = lw + rw;

  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + total + '" height="20" role="img" aria-label="' +
    escXml(fullLabel) + '">' +
    '<title>' + escXml(fullLabel) + '</title>' +
    '<linearGradient id="rd-sheen" x2="0" y2="100%">' +
    '<stop offset="0" stop-color="#fff" stop-opacity=".25"></stop>' +
    '<stop offset="1" stop-opacity=".05"></stop></linearGradient>' +
    '<rect x="0" y="0" width="' + lw + '" height="20" rx="3" fill="#555"></rect>' +
    '<rect x="' + lw + '" y="0" width="' + rw + '" height="20" rx="3" fill="' + color + '"></rect>' +
    '<rect x="0" y="0" width="' + lw + '" height="20" rx="3" fill="url(#rd-sheen)"></rect>' +
    '<rect x="' + lw + '" y="0" width="' + rw + '" height="20" rx="3" fill="url(#rd-sheen)"></rect>' +
    '<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">' +
    '<text x="' + (lw / 2) + '" y="14">' + escXml(leftText) + '</text>' +
    '<text x="' + (lw + rw / 2) + '" y="14">' + escXml(rightText) + '</text>' +
    '</g></svg>';
}

/* ---------- baseline diff renderers (v1.1.0) ---------- */

function signed(value) {
  const v = Number(value);
  const n = Number.isFinite(v) ? v : 0;
  return (n > 0 ? '+' : '') + String(n);
}

function diffArray(value) {
  return Array.isArray(value) ? value : [];
}

function diffTarget(opts) {
  const owner = opts && opts.owner;
  const name = opts && opts.name;
  if (owner && name) return String(owner) + '/' + String(name);
  return String(name || owner || '');
}

/**
 * Render a diffReports() result as README / step-summary ready Markdown.
 * Pure string function; does not require or import lib/diff.js.
 */
function renderDiffMarkdown(diff, options) {
  const opts = options || {};
  const d = diff || {};
  const base = d.base || {};
  const head = d.head || {};
  const target = diffTarget(opts);
  const L = [];

  L.push('# RepoDoctor diff' + (target ? ' for ' + escMd(target) : ''));
  L.push('');
  if (d.summary) {
    L.push(escMd(d.summary));
    L.push('');
  }
  L.push('**Before → After: ' + escMd(base.score == null ? '—' : base.score) + '/100 (' +
    escMd(base.grade || '—') + ') → ' + escMd(head.score == null ? '—' : head.score) + '/100 (' +
    escMd(head.grade || '—') + ') · ' + signed(d.delta) + ' points (' + escMd(d.gradeDelta || '') + ')**');
  L.push('');

  L.push('## Categories');
  L.push('');
  L.push('| Category | Before | After | Δ |');
  L.push('| --- | ---: | ---: | ---: |');
  diffArray(d.categories).forEach(function (cat) {
    L.push('| ' + escMd(cat && cat.name) + ' | ' + escMd(cat && cat.baseScore) + ' | ' +
      escMd(cat && cat.headScore) + ' | ' + signed(cat && cat.delta) + ' |');
  });
  L.push('');

  L.push('## Fixed');
  L.push('');
  const fixed = diffArray(d.fixed);
  if (!fixed.length) {
    L.push('- [x] No newly fixed checks.');
  } else {
    fixed.forEach(function (check) {
      L.push('- [x] ' + escMd((check && (check.title || check.id)) || '') + ' — ' +
        escMd(check && check.category) + ' (w' + escMd(check && check.weight) + ')');
    });
  }
  L.push('');

  L.push('## Regressed');
  L.push('');
  const broken = diffArray(d.broken);
  if (!broken.length) {
    L.push('- No newly broken checks.');
  } else {
    broken.forEach(function (check) {
      L.push('- ✗ ' + escMd((check && (check.title || check.id)) || '') + ' — ' +
        escMd(check && check.category) + ' (w' + escMd(check && check.weight) + ')');
    });
  }
  L.push('');

  L.push('## Changed');
  L.push('');
  L.push('| Check | From | To | Before detail | After detail |');
  L.push('| --- | --- | --- | --- | --- |');
  const changed = diffArray(d.changed);
  if (!changed.length) {
    L.push('| — | — | — | No other status changes. | |');
  } else {
    changed.forEach(function (check) {
      L.push('| ' + escMd((check && (check.title || check.id)) || '') + ' | ' +
        escMd(check && check.from) + ' | ' + escMd(check && check.to) + ' | ' +
        escMd(check && check.baseDetail) + ' | ' + escMd(check && check.headDetail) + ' |');
    });
  }
  L.push('');

  L.push('---');
  L.push('');
  L.push('Generated by [RepoDoctor](https://github.com/Feynman-13/repo-doctor) · base ' +
    escMd(base.generatedAt || 'unknown') + ' → head ' + escMd(head.generatedAt || 'unknown') + '.');
  return L.join('\n');
}

// Terminal text is plain text, but neutralise ANSI/control bytes and raw HTML
// so a pasted check title cannot smuggle escapes or markup into logs.
function escTerm(value) {
  return String(value == null ? '' : value)
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function asciiBar(score, width) {
  const w = Math.max(1, Math.min(40, Number(width) || 20));
  const n = Math.max(0, Math.min(w, Math.round(((Number(score) || 0) / 100) * w)));
  return '[' + '#'.repeat(n) + '-'.repeat(w - n) + ']';
}

/**
 * Render a diffReports() result as a compact terminal block.
 * color:false suppresses every ANSI sequence.
 */
function renderDiffTerminal(diff, options) {
  const opts = options || {};
  const color = opts.color !== false;
  const d = diff || {};
  const base = d.base || {};
  const head = d.head || {};
  const out = [];

  out.push(ansi(A.bold, 'RepoDoctor diff', color));
  out.push('Score ' + escTerm(base.score) + ' (' + escTerm(base.grade) + ') -> ' +
    escTerm(head.score) + ' (' + escTerm(head.grade) + ')  ' +
    ansi((Number(d.delta) || 0) >= 0 ? A.green : A.red,
      signed(d.delta) + ' points  ' + escTerm(d.gradeDelta), color));
  if (d.summary) out.push(escTerm(d.summary));
  out.push('');

  out.push(ansi(A.bold, 'CATEGORIES', color));
  diffArray(d.categories).forEach(function (cat) {
    const score = cat && cat.headScore;
    out.push('  ' + escTerm(cat && cat.name).padEnd(13) +
      ansi(gradeAnsi(gradeFromScore(score)), asciiBar(score, 20), color) +
      '  ' + signed(cat && cat.delta));
  });
  out.push('');

  out.push(ansi(A.bold, 'CHECKS', color));
  const fixed = diffArray(d.fixed);
  const broken = diffArray(d.broken);
  const changed = diffArray(d.changed);
  out.push('  ' + ansi(A.green, '+ Fixed: ' + fixed.length, color));
  fixed.forEach(function (check) {
    out.push('    + ' + ansi(A.green, escTerm((check && (check.title || check.id)) || ''), color));
  });
  out.push('  ' + ansi(A.red, '- Broken: ' + broken.length, color));
  broken.forEach(function (check) {
    out.push('    - ' + ansi(A.red, escTerm((check && (check.title || check.id)) || ''), color));
  });
  out.push('  ' + ansi(A.yellow, '~ Changed: ' + changed.length, color) +
    '   Unchanged: ' + escTerm(d.unchanged));
  changed.forEach(function (check) {
    out.push('    ~ ' + escTerm((check && (check.title || check.id)) || '') + '  ' +
      escTerm(check && check.from) + ' -> ' + escTerm(check && check.to));
  });
  out.push('');
  out.push(ansi(A.dim, 'Generated by RepoDoctor · base ' + escTerm(base.generatedAt || 'unknown') +
    ' -> head ' + escTerm(head.generatedAt || 'unknown'), color));
  return out.join('\n');
}

module.exports = {
  renderTerminal, renderMarkdown, renderHtml, renderBadge,
  renderDiffMarkdown, renderDiffTerminal
};

