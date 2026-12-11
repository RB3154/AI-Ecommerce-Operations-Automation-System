// Callers of SUB · Shopify Webhook Guard (Modules 1, 4a, 6a) → "Add run number"
// (Code node between Webhook and "Guard: verify + de-duplicate"; Mode: Run Once for All Items, JavaScript)
// Adds THIS run's n8n execution id, so the Guard can label the Shopify ticket with it. If this run later
// crashes, SUB · Error Handler gets this same id from n8n and releases exactly that ticket.
// The Guard runs as a sub-workflow with its own execution id, which is why the caller has to pass its own.
// The binary raw body is kept untouched: the Guard checks the Shopify signature on it.
return $input.all().map((item) => ({
  json: { ...item.json, caller_execution_id: String($execution.id) },
  binary: item.binary,
}));
