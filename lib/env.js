const fs = require('fs');
const path = require('path');

const externalEnvKeys = new Set(
  Object.keys(process.env).filter(
    (k) => process.env[k] !== undefined && process.env[k] !== ''
  )
);

const loadedKeys = new Set();
let lastEnvPath = null;
let lastEnvExists = null;
let lastEnvMtimeMs = -1;

function parseEnvContent(raw) {
  const result = {};
  const cleaned = raw.replace(/^\uFEFF/, '');
  for (const rawLine of cleaned.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) {
      line = line.slice(7).trim();
    }
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function syncEnv(envPath = process.env.ENV_FILE || path.join(__dirname, '..', '.env')) {
  const resolvedPath = path.resolve(envPath);
  let stat = null;
  let exists = false;
  try {
    stat = fs.statSync(resolvedPath);
    exists = stat.isFile();
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  const mtimeMs = exists ? stat.mtimeMs : -1;
  if (
    lastEnvPath === resolvedPath &&
    lastEnvExists === exists &&
    lastEnvMtimeMs === mtimeMs
  ) {
    return;
  }

  lastEnvPath = resolvedPath;
  lastEnvExists = exists;
  lastEnvMtimeMs = mtimeMs;

  const parsed = exists ? parseEnvContent(fs.readFileSync(resolvedPath, 'utf8')) : {};

  for (const prevKey of Array.from(loadedKeys)) {
    if (externalEnvKeys.has(prevKey)) continue;
    if (!(prevKey in parsed) || parsed[prevKey] === '') {
      delete process.env[prevKey];
      loadedKeys.delete(prevKey);
    }
  }

  for (const [key, value] of Object.entries(parsed)) {
    if (externalEnvKeys.has(key)) continue;
    if (value === '') {
      delete process.env[key];
      loadedKeys.delete(key);
    } else {
      process.env[key] = value;
      loadedKeys.add(key);
    }
  }
}

function resetEnvCacheForTesting() {
  lastEnvPath = null;
  lastEnvExists = null;
  lastEnvMtimeMs = -1;
}

module.exports = {
  loadEnv: syncEnv,
  syncEnv,
  resetEnvCacheForTesting,
};
