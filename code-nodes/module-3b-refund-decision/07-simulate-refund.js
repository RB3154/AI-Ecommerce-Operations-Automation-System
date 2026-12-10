// Module 3b · Refund decision
// n8n node: "Simulate refund" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Needs NODE_FUNCTION_ALLOW_BUILTIN=crypto (set in docker-compose.yml).
//
// APP_MODE=mock only ("Live mode?" sends live mode to its own error ending before this node).
// Stands in for Shopify's refund call: no money moves anywhere. The reference starts with SIM- so it can
// never be mistaken for a real Shopify refund id.
// Input:  the row from "Start refund" { started, refund_amount }. Reads "Record decision" (request_row_id).
// Output: { refund_reference: 'SIM-<request id>-<8 hex>', refund_status: 'simulated', amount }

const crypto = require('crypto');
const start = $input.first().json;
const rec = $('Record decision').first().json;

return [{
  json: {
    refund_reference: `SIM-${rec.request_row_id}-${crypto.randomBytes(4).toString('hex')}`,
    refund_status: 'simulated',
    amount: Number(start.refund_amount),
  },
}];
