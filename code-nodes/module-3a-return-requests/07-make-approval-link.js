// Module 3a · Return requests
// n8n node: "Make approval link" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Needs NODE_FUNCTION_ALLOW_BUILTIN=crypto (set in docker-compose.yml).
//
// Makes the one-time Approve/Reject link for a request that needs a person's decision.
// Input:  the verdict from "Check eligibility". Reads the "returns" settings from "Get order".
// Output: the verdict, plus { token_hash, expires_at, approve_url, reject_url } ('' each when no decision is needed).
// - token: 32 random bytes, URL-safe (43 characters). It exists ONLY inside the two URLs (sent to Slack);
//   the database stores its SHA-256 (token_hash), so reading the table is not enough to approve anything.
// - Both URLs share one token; whichever is confirmed first uses it up (Module 3b).

const crypto = require('crypto');
const DAY_MS = 24 * 60 * 60 * 1000;

const v = $input.first().json;
const settings = $('Get order').first().json.returns_settings || {};
const days = Number(settings.link_expiry_days) > 0 ? Number(settings.link_expiry_days) : 7;
const base = String(settings.decision_base_url || 'http://localhost:5679').replace(/\/+$/, '');

let link = { token_hash: '', expires_at: '', approve_url: '', reject_url: '' };
if (v.needs_approval) {
  const token = crypto.randomBytes(32).toString('base64url');
  const url = `${base}/webhook/refund-decision?token=${token}&action=`;
  link = {
    token_hash: crypto.createHash('sha256').update(token).digest('hex'),
    expires_at: new Date(Date.now() + days * DAY_MS).toISOString(),
    approve_url: url + 'approve',
    reject_url: url + 'reject',
  };
}

return [{ json: { ...v, ...link } }];
