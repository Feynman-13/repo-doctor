'use strict';

// RepoDoctor local configuration. Dependency-free, Node 18+.
// The only side effect is reading JSON files; normalization and application
// of results are pure functions.

const fs = require('node:fs');
const path = require('node:path');

const CONFIG_FILE = '.repodoctor.json';
const IGNORE_DETAIL = 'Ignored by .repodoctor config.';

function emptyConfig() {
  return { failUnder: 0, failDelta: 0, ignore: [], weights: {} };
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function describe(err) {
  return err && err.message ? err.message : String(err);
}

function readJsonFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`Cannot read RepoDoctor config ${file}: ${describe(err)}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`Invalid JSON in RepoDoctor config ${file}: ${describe(err)}`);
  }
  if (!isObject(parsed)) {
    throw new Error(`RepoDoctor config ${file} must contain a JSON object`);
  }
  return parsed;
}

function pick(raw, camel, kebab) {
  if (Object.prototype.hasOwnProperty.call(raw, camel)) {
    return { found: true, key: camel, value: raw[camel] };
  }
  if (Object.prototype.hasOwnProperty.call(raw, kebab)) {
    return { found: true, key: kebab, value: raw[kebab] };
  }
  return { found: false, key: camel, value: undefined };
}

function threshold(raw, camel, kebab, source) {
  const picked = pick(raw, camel, kebab);
  if (!picked.found) return 0;
  const value = picked.value;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`RepoDoctor config ${source}: ${picked.key} must be a non-negative number`);
  }
  return value;
}

function ignoreList(raw, source) {
  if (!Object.prototype.hasOwnProperty.call(raw, 'ignore')) return [];
  const value = raw.ignore;
  if (!Array.isArray(value)) {
    throw new Error(`RepoDoctor config ${source}: ignore must be an array of strings`);
  }
  return value.map((item, index) => {
    if (typeof item !== 'string') {
      throw new Error(`RepoDoctor config ${source}: ignore[${index}] must be a string`);
    }
    return item;
  });
}

function weightsMap(raw, source) {
  if (!Object.prototype.hasOwnProperty.call(raw, 'weights')) return {};
  const value = raw.weights;
  if (!isObject(value)) {
    throw new Error(`RepoDoctor config ${source}: weights must be an object of positive numbers`);
  }
  const out = {};
  for (const key of Object.keys(value)) {
    const weight = value[key];
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight <= 0) {
      throw new Error(`RepoDoctor config ${source}: weights.${key} must be a positive number`);
    }
    // defineProperty also handles a literal "__proto__" key safely.
    Object.defineProperty(out, key, {
      value: weight, enumerable: true, writable: true, configurable: true
    });
  }
  return out;
}

function normalize(raw, source) {
  return {
    failUnder: threshold(raw, 'failUnder', 'fail-under', source),
    failDelta: threshold(raw, 'failDelta', 'fail-delta', source),
    ignore: ignoreList(raw, source),
    weights: weightsMap(raw, source)
  };
}

/**
 * Load local configuration for a workspace.
 * @param {string} dir Repository/workspace directory.
 * @param {string} [explicitPath] Explicit JSON file; wins over auto-discovery.
 * @returns {{failUnder: number, failDelta: number, ignore: string[], weights: object}}
 */
function loadConfig(dir, explicitPath) {
  if (explicitPath) {
    const full = path.resolve(String(explicitPath));
    return normalize(readJsonFile(full), full);
  }

  const base = typeof dir === 'string' && dir ? dir : '.';
  const configPath = path.join(base, CONFIG_FILE);
  if (fs.existsSync(configPath)) {
    return normalize(readJsonFile(configPath), configPath);
  }

  const pkgPath = path.join(base, 'package.json');
  if (!fs.existsSync(pkgPath)) return emptyConfig();
  const pkg = readJsonFile(pkgPath);
  if (!Object.prototype.hasOwnProperty.call(pkg, 'repodoctor') || !isObject(pkg.repodoctor)) {
    return emptyConfig();
  }
  return normalize(pkg.repodoctor, `${pkgPath} (repodoctor)`);
}

/**
 * Apply ignore rules and weight overrides to check results without mutating
 * the input array or its result objects.
 */
function applyConfig(results, config) {
  const list = Array.isArray(results) ? results : [];
  const cfg = isObject(config) ? config : null;
  if (!cfg) return list.slice();

  const ignore = Array.isArray(cfg.ignore) ? cfg.ignore : [];
  const weights = isObject(cfg.weights) ? cfg.weights : {};
  const ignored = new Set(
    ignore.filter((id) => typeof id === 'string').map((id) => id.toLowerCase())
  );
  const weighted = new Map();
  for (const key of Object.keys(weights)) {
    const weight = weights[key];
    if (typeof weight === 'number' && Number.isFinite(weight) && weight > 0) {
      weighted.set(key.toLowerCase(), weight);
    }
  }
  if (!ignored.size && !weighted.size) return list.slice();

  return list.map((result) => {
    if (!isObject(result)) return result;
    const copy = Object.assign({}, result);
    const id = result.id == null ? '' : String(result.id).toLowerCase();
    if (id && ignored.has(id)) {
      copy.status = 'skip';
      copy.detail = IGNORE_DETAIL;
    }
    if (id && weighted.has(id)) {
      copy.weight = weighted.get(id);
    }
    return copy;
  });
}

module.exports = { loadConfig, applyConfig };
