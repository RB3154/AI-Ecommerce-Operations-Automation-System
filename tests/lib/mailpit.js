'use strict';
// Finds emails in Mailpit (the dev mail catcher) by exact recipient, so earlier runs' emails never count.
const { localBase } = require('./local');

const MAILPIT = localBase(process.env.MAILPIT_BASE || 'http://localhost:8025');

const mailpitQuery = (to) => `to:${to}`;

async function findMail({ to }) {
  const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(mailpitQuery(to))}`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Mailpit search failed: HTTP ${res.status}`);
  const data = await res.json();
  return (data.messages || []).map((m) => ({ id: m.ID, subject: m.Subject, to: (m.To || []).map((t) => t.Address) }));
}

module.exports = { mailpitQuery, findMail };
