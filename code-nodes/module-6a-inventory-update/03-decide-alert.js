// Module 6a · Inventory Update, Stage 3
// n8n node: "Decide alert" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Runs after "Respond 200 Accepted".
//
// Alerts ONLY when the stock STATUS changes (in stock / low stock / out of stock), so the team is not
// spammed every time a low item drops by one more unit. Every number comes from "Save stock level"
// (the database), never from AI.
// Output: { alert, alert_type, text, ...the saved row }

const s = $('Save stock level').first().json;
const u = $('Validate inventory update').first().json.update;
const units = (n) => `${n} unit${Math.abs(n) === 1 ? '' : 's'}`;
const sim = u.is_simulated ? '  _(SIMULATED)_' : '';
const change = `*Change:* ${s.previous_quantity} → ${s.current_quantity}  ·  *SKU:* ${s.sku}`;

let alertType = null;
let lines = [];

if (s.previous_status !== s.current_status) {
  alertType = s.current_status;              // 'low_stock' | 'out_of_stock' | 'in_stock'

  if (s.current_status === 'out_of_stock') {
    lines = [
      `:rotating_light: *Out of stock: ${s.title}*${sim}`,
      `${s.title} has run out. Current inventory is ${units(s.current_quantity)}, so customers cannot buy it until it is restocked.`,
    ];
  } else if (s.current_status === 'low_stock') {
    lines = [
      `:warning: *Low stock: ${s.title}*${sim}`,
      `${s.title} has reached low-stock status. Current inventory is ${units(s.current_quantity)}, at or below the configured threshold of ${s.threshold}.`,
      s.previous_status === 'out_of_stock' ? '_Partly restocked, but still low._' : null,
    ];
  } else {
    lines = [
      `:white_check_mark: *Back in stock: ${s.title}*${sim}`,
      `${s.title} is above its threshold again. Current inventory is ${units(s.current_quantity)} (threshold ${s.threshold}).`,
    ];
  }
  lines.push(change);
}

return [{
  json: {
    alert: alertType !== null,
    alert_type: alertType,
    text: lines.filter(Boolean).join('\n'),
    ...s,
  },
}];
