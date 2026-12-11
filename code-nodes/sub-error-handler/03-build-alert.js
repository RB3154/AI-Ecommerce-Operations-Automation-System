// SUB · Error Handler, Path A
// n8n node: "Build alert" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Input: "Describe the crash" joined by position with "Record + release" (Merge "Join crash + result"):
//   { ...crash, log_id, events_released }   the log row was written
//   { ...crash, error }                      writing the log failed (Record + release: On Error = continue)
// Output: { text } for SUB · Notify Slack. The alert always goes out, even when the log could not be written.

// Slack turns <!channel>, <@user> and <link|text> into real pings and links, so every outside text is
// escaped the way Slack documents (& < >) before it goes into the message (security fix L2).
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const raw = $input.first().json;
const c = { ...raw, workflow_name: esc(raw.workflow_name), failed_node: esc(raw.failed_node), error_message: esc(raw.error_message) };
let text;
if (c.is_trigger_failure) {
  text = `⚠️ ${c.workflow_name}: the trigger failed: ${c.error_message}.`;
} else {
  text = `⚠️ ${c.workflow_name} crashed at "${c.failed_node}": ${c.error_message} (execution ${c.execution_reference}).`;
  if (c.log_id == null) text += ' Could not write the log row.';
  else if (Number(c.events_released) > 0) text += ' The Shopify ticket was released, so a retry or re-send of this delivery will be processed. If the run had already saved the data, check that its follow-up steps (email, Slack) ran.';
}
if (c.is_trigger_failure && c.log_id == null) text += ' Could not write the log row.';

return [{ json: { text } }];
