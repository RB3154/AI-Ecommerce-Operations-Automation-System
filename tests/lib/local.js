'use strict';
// Security fix L-1: test scripts send signed Shopify bodies and secret headers, so their targets may only be this
// computer. An override (N8N_BASE, MAILPIT_BASE) pointing anywhere else stops the script instead of sending.
function localBase(url) {
  let u;
  try { u = new URL(url); } catch { throw new Error(`Refusing ${url}: only localhost targets are allowed`); }
  if (!['localhost', '127.0.0.1'].includes(u.hostname) || !['http:', 'https:'].includes(u.protocol))
    throw new Error(`Refusing ${url}: only localhost targets are allowed`);
  return url.replace(/\/+$/, '');
}
module.exports = { localBase };
