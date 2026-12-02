// Module 6a · Inventory Update, Stage 1
// n8n node: "Validate inventory update" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Runs on the "process" output of "Route by verdict" (so the signature is already verified).
//
// Checks the inventory_levels/update body BEFORE anything is stored.
// Output: { valid, errors, update, guard }
// Shopify sends: { inventory_item_id, location_id, available, updated_at }.
// "available" is the NEW stock level (not a change), and it can be negative if the store oversold.

const g = $input.first().json;               // the guard's output: { verdict, webhook_id, topic, body, ... }
const b = g.body || {};
const errors = [];

if (g.topic !== 'inventory_levels/update') {
  errors.push(`Unexpected topic "${g.topic}" (this endpoint only accepts inventory_levels/update)`);
}

const isId = (v) => /^\d{1,19}$/.test(String(v ?? ''));
if (!isId(b.inventory_item_id)) errors.push('Missing or invalid inventory_item_id');

// null means Shopify does not track stock for this item, so there is nothing to monitor.
if (b.available === null || b.available === undefined) {
  errors.push('available is missing (stock is not tracked for this item)');
} else if (!Number.isInteger(b.available) || Math.abs(b.available) > 1000000) {
  errors.push(`available must be a whole number (got "${b.available}")`);
}

const isSimulated = ($env.APP_MODE || 'mock') !== 'live';

return [{
  json: {
    valid: errors.length === 0,
    errors,
    update: {
      inventory_item_id: isId(b.inventory_item_id) ? String(b.inventory_item_id) : null,
      location_id: isId(b.location_id) ? String(b.location_id) : null,
      available: Number.isInteger(b.available) ? b.available : null,
      shopify_updated_at: b.updated_at ?? null,
      is_simulated: isSimulated,
    },
    guard: g,
  },
}];
