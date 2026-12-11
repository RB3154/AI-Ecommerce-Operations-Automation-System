// SUB · Shopify Webhook Guard → "Decide verdict"
// Turns the two checks into ONE answer for the calling workflow:
//   verdict = process   → new, genuine delivery: go ahead
//           = duplicate → genuine, but we already received this exact delivery: do nothing.
//             Reply 200 if it was finished; 503 "busy, retry later" if the first copy is still processing,
//             so Shopify keeps retrying (if that first run died, SUB · Error Handler frees the ticket and a later retry gets in)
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
} else if (claim.prior_status === 'processing') {
  verdict = 'duplicate';
  httpStatus = 503;            // not 200: Shopify must keep retrying in case the first run never finishes
  reason = `Still being processed (received ${claim.received_count} times): retry later`;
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
