// SUB · Shopify Webhook Guard → "Decide verdict"
// Turns the two checks into ONE answer for the calling workflow:
//   verdict = process   → new, genuine delivery: go ahead
//           = duplicate → genuine, but we already received this exact delivery: reply 200, do nothing
//           = rejected  → signature wrong or missing: reply 401
const v = $('Verify Shopify signature').first().json;
const claim = $input.first().json;

let verdict, httpStatus, reason = v.reason;
if (!v.signature_ok) {
  verdict = 'rejected';
  httpStatus = 401;
} else if (claim.prior_status === null || claim.prior_status === undefined || claim.prior_status === 'failed') {
  verdict = 'process';
  httpStatus = 200;
  reason = claim.prior_status === 'failed' ? 'Retry of a previously failed delivery' : null;
} else {
  verdict = 'duplicate';
  httpStatus = 200;            // 200 so Shopify stops re-sending
  reason = `Webhook ID already seen (status: ${claim.prior_status}, received ${claim.received_count} times)`;
}

return [{
  json: {
    verdict,
    http_status: httpStatus,
    reason,
    webhook_id: v.webhook_id,
    topic: v.topic,
    shop_domain: v.shop_domain,
    event_row_id: claim.event_row_id ?? null,
    received_count: claim.received_count ?? null,
    headers: v.headers,
    body: v.body,
  },
}];
