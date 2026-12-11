'use strict';
// Reads KEY=value lines from the project's .env at runtime. Values are returned to the caller only:
// nothing here prints them, and callers must never print them either.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');

function readEnv(file = path.join(ROOT, '.env')) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const i = line.indexOf('=');
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return env;
}

// process.env wins (so a run can override one value), then .env.
const secret = (name, env = readEnv()) => {
  const v = process.env[name] || env[name];
  if (!v) throw new Error(`${name} is not set in .env`);
  return v;
};

module.exports = { readEnv, secret, ROOT };
