'use strict';

// Pure scoring layer. No imports, so the browser build can eval it directly.

const STATUS_POINTS = { pass: 1, warn: 0.6, fail: 0 };

// Display weights from SPEC (activity corrected to 15 = 6+5+4).
const CATEGORY_WEIGHTS = [
  { name: 'docs', weight: 40 },
  { name: 'automation', weight: 27 },
  { name: 'testing', weight: 21 },
  { name: 'dependencies', weight: 15 },
  { name: 'security', weight: 12 },
  { name: 'activity', weight: 15 },
  { name: 'hygiene', weight: 7 }
];

function counted(status) {
  return Object.prototype.hasOwnProperty.call(STATUS_POINTS, status);
}

function pointsFor(status) {
  return counted(status) ? STATUS_POINTS[status] : 0;
}

function gradeFor(score) {
  const n = Number(score) || 0;
  if (n >= 90) return 'A';
  if (n >= 80) return 'B';
  if (n >= 70) return 'C';
  if (n >= 60) return 'D';
  return 'F';
}

function weightOf(result) {
  const w = Number(result && result.weight);
  return Number.isFinite(w) && w > 0 ? w : 0;
}

function scoreCheckResults(results, ctx) {
  const list = Array.isArray(results) ? results : [];
  const context = ctx && typeof ctx === 'object' ? ctx : {};

  let earned = 0;
  let possible = 0;
  for (const r of list) {
    if (!counted(r && r.status)) continue; // skip / info are excluded
    const w = weightOf(r);
    possible += w;
    earned += w * pointsFor(r.status);
  }
  const score = possible > 0 ? Math.round((earned / possible) * 100) : 0;

  const categories = CATEGORY_WEIGHTS.map((cat) => {
    let catEarned = 0;
    let catPossible = 0;
    for (const r of list) {
      if (!r || r.category !== cat.name || !counted(r.status)) continue;
      const w = weightOf(r);
      catPossible += w;
      catEarned += w * pointsFor(r.status);
    }
    return {
      name: cat.name,
      score: catPossible > 0 ? Math.round((catEarned / catPossible) * 100) : 0,
      weight: cat.weight
    };
  });

  const recommendations = list
    .filter((r) => r && (r.status === 'fail' || r.status === 'warn'))
    .map((r) => ({
      id: r.id,
      title: r.title || r.id,
      detail: String(r.detail || ''),
      impact: Math.round(weightOf(r) * (1 - pointsFor(r.status)) * 10) / 10,
      fix: r.fix || null
    }))
    .sort((a, b) => b.impact - a.impact || String(a.id).localeCompare(String(b.id)))
    .slice(0, 8);

  let generatedAt;
  if (context.now != null && Number.isFinite(new Date(context.now).getTime())) {
    generatedAt = new Date(context.now).toISOString();
  } else {
    generatedAt = new Date().toISOString();
  }

  return {
    score,
    grade: gradeFor(score),
    categories,
    checks: list,
    recommendations,
    meta: {
      generatedAt,
      source: context.source || (context.github ? 'github' : 'local'),
      name: context.name || null,
      owner: context.owner || null,
      durationMs: Number.isFinite(Number(context.durationMs)) ? Number(context.durationMs) : 0,
      checksTotal: list.length,
      checksRun: list.filter((r) => r && counted(r.status)).length
    }
  };
}

module.exports = {
  scoreCheckResults,
  gradeFor,
  STATUS_POINTS,
  CATEGORY_WEIGHTS
};
