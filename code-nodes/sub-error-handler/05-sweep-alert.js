// SUB · Error Handler, Path B (sweep)
// n8n node: "Sweep result" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Input: the one row from "Release stuck tickets": { released, event_types }
// Output: { skip: true } when nothing was released (no log row, no Slack every 20 minutes);
// otherwise the log fields for SUB · Log Automation Event plus the Slack text.

const { released, event_types } = $input.first().json;
const n = Number(released) || 0;
if (n === 0) return [{ json: { skip: true } }];

const types = (Array.isArray(event_types) ? event_types : []).join(', ');
const what = n === 1 ? 'Shopify delivery' : 'Shopify deliveries';
return [{
  json: {
    skip: false,
    workflow_name: 'error-handler',
    execution_reference: String($execution.id),
    event_type: 'processed_events/sweep',
    execution_status: 'failed',
    error_message: `Released ${n} ${what} stuck in processing over 20 minutes (${types})`,
    details: { released: n, event_types: Array.isArray(event_types) ? event_types : [], is_simulated: ($env.APP_MODE || 'mock').trim().toLowerCase() !== 'live' },
    text: `⚠️ Sweep: released ${n} stuck ${what} (${types}), so Shopify's next retry will be processed.`,
  },
}];
