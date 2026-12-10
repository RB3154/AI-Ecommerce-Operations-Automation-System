// Module 3b · Refund decision
// n8n node: "Check link" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Needs NODE_FUNCTION_ALLOW_BUILTIN=crypto (set in docker-compose.yml).
//
// First check of an Approve/Reject link, BEFORE the database is asked anything.
// Input:  the GET Webhook item { headers, params, query, body }. Query: token, action.
// Output: { ok, action, token, token_hash }   ok=false for a token that is not 43 URL-safe characters or an
//         action other than approve/reject (then token and token_hash are ''). The database only ever sees the hash.

const crypto = require('crypto');
const q = $input.first().json.query || {};
const token = typeof q.token === 'string' ? q.token : '';
const action = typeof q.action === 'string' ? q.action : '';

const ok = /^[A-Za-z0-9_-]{43}$/.test(token) && ['approve', 'reject'].includes(action);

return [{
  json: {
    ok,
    action: ok ? action : '',
    token: ok ? token : '',
    token_hash: ok ? crypto.createHash('sha256').update(token).digest('hex') : '',
  },
}];
