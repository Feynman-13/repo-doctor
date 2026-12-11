'use strict';

/**
 * RepoDoctor report comparison (v1.1.0 baseline diff).
 * Pure logic: no imports, no I/O — usable from CLI, Action and browser bundles.
 */

const CATEGORY_ORDER = ['docs', 'automation', 'testing', 'dependencies', 'security', 'activity', 'hygiene'];
const GRADE_INDEX = { A: 5, B: 4, C: 3, D: 2, F: 1 };
// pass is best, fail is worst, warn sits between them; skip/info have no rank.
const STATUS_RANK = { pass: 3, warn: 2, fail: 1 };

function validateReport(report, label) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    throw new Error('diffReports: ' + label + ' report must be an object');
  }
  if (!Array.isArray(report.checks)) {
    throw new Error('diffReports: ' + label + ' report is missing a checks array');
  }
  if (typeof report.score !== 'number' || !Number.isFinite(report.score)) {
    throw new Error('diffReports: ' + label + ' report is missing a numeric score');
  }
}

function normalizeGrade(grade, score) {
  const g = String(grade == null ? '' : grade).trim().toUpperCase();
  if (Object.prototype.hasOwnProperty.call(GRADE_INDEX, g)) return g;
  const s = Number(score);
  if (s >= 90) return 'A';
  if (s >= 80) return 'B';
  if (s >= 70) return 'C';
  if (s >= 60) return 'D';
  return 'F';
}

function normalizeStatus(status) {
  const s = String(status == null ? '' : status).trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(STATUS_RANK, s) || s === 'skip' || s === 'info' ? s : 'info';
}

function generatedAtOf(report) {
  const meta = report && report.meta;
  return meta && meta.generatedAt != null ? String(meta.generatedAt) : '';
}

function weightOf(check) {
  const w = Number(check && check.weight);
  return Number.isFinite(w) && w > 0 ? w : 0;
}

function checksById(report) {
  const map = new Map();
  report.checks.forEach(function (check) {
    if (!check || check.id == null) return;
    const id = String(check.id);
    if (!map.has(id)) map.set(id, check);
  });
  return map;
}

function sortByWeightThenId(a, b) {
  return b.weight - a.weight || String(a.id).localeCompare(String(b.id));
}

function gradeDeltaOf(baseGrade, headGrade) {
  const n = GRADE_INDEX[headGrade] - GRADE_INDEX[baseGrade];
  return baseGrade + ' → ' + headGrade + ' (' + (n >= 0 ? '+' : '-') + Math.abs(n) + ' grades)';
}

function categoriesOf(report) {
  const out = new Map();
  if (Array.isArray(report.categories)) {
    report.categories.forEach(function (cat) {
      if (!cat || !cat.name) return;
      const n = Number(cat.score);
      out.set(String(cat.name), Number.isFinite(n) ? n : 0);
    });
  }
  return out;
}

function orderedCategoryNames(names) {
  const ordered = CATEGORY_ORDER.filter(function (name) { return names.has(name); });
  Array.from(names).filter(function (name) { return CATEGORY_ORDER.indexOf(name) === -1; })
    .sort().forEach(function (name) { ordered.push(name); });
  return ordered;
}

function detailOf(check) {
  return check && check.detail != null ? String(check.detail) : '';
}

/**
 * Compare two saved RepoDoctor reports by check id.
 * @param {object} base baseline report (report.score numeric, report.checks array)
 * @param {object} head current report
 * @returns {object} plain diff object; never mutates its inputs
 */
function diffReports(base, head) {
  validateReport(base, 'base');
  validateReport(head, 'head');

  const baseGrade = normalizeGrade(base.grade, base.score);
  const headGrade = normalizeGrade(head.grade, head.score);
  const delta = head.score - base.score;
  const gradeDelta = gradeDeltaOf(baseGrade, headGrade);

  const baseMap = checksById(base);
  const headMap = checksById(head);
  const ids = Array.from(new Set(Array.from(baseMap.keys()).concat(Array.from(headMap.keys()))));
  const fixed = [];
  const broken = [];
  const changed = [];
  let unchanged = 0;

  ids.forEach(function (id) {
    const oldCheck = baseMap.get(id);
    const newCheck = headMap.get(id);
    if (!oldCheck || !newCheck) return; // a check absent from one side cannot be compared

    const from = normalizeStatus(oldCheck.status);
    const to = normalizeStatus(newCheck.status);
    if (from === to) {
      unchanged += 1;
      return;
    }

    const info = {
      id: id,
      title: String((newCheck.title || oldCheck.title) || id),
      category: String((newCheck.category || oldCheck.category) || ''),
      weight: weightOf(newCheck.weight != null ? newCheck : oldCheck)
    };
    const oldRank = STATUS_RANK[from];
    const newRank = STATUS_RANK[to];
    if (to === 'pass' && oldRank != null && newRank > oldRank) {
      fixed.push(info);
    } else if (to === 'fail' && oldRank != null && oldRank > newRank) {
      broken.push(info);
    } else {
      changed.push(Object.assign({}, info, {
        from: from,
        to: to,
        baseDetail: detailOf(oldCheck),
        headDetail: detailOf(newCheck)
      }));
    }
  });

  fixed.sort(sortByWeightThenId);
  broken.sort(sortByWeightThenId);
  changed.sort(sortByWeightThenId);

  const baseCats = categoriesOf(base);
  const headCats = categoriesOf(head);
  const names = new Set(Array.from(baseCats.keys()).concat(Array.from(headCats.keys())));
  const categories = orderedCategoryNames(names).map(function (name) {
    const b = baseCats.has(name) ? baseCats.get(name) : 0;
    const h = headCats.has(name) ? headCats.get(name) : 0;
    return { name: name, baseScore: b, headScore: h, delta: h - b };
  });

  const trend = delta > 0 ? 'Score improved by ' + delta + ' points'
    : delta < 0 ? 'Score dropped by ' + Math.abs(delta) + ' points'
      : 'Score unchanged';
  const summary = trend + ' (' + baseGrade + ' → ' + headGrade + '): fixed ' +
    fixed.length + ' checks, broke ' + broken.length + '.';

  return {
    base: { score: base.score, grade: baseGrade, generatedAt: generatedAtOf(base) },
    head: { score: head.score, grade: headGrade, generatedAt: generatedAtOf(head) },
    delta: delta,
    gradeDelta: gradeDelta,
    categories: categories,
    fixed: fixed,
    broken: broken,
    changed: changed,
    unchanged: unchanged,
    summary: summary
  };
}

module.exports = { diffReports };
