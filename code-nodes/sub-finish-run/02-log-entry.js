// SUB · Finish run → "Log entry" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Runs on every path: straight from the Switch, or after "Alert on Slack" (whose output is Slack's answer,
// not the log fields). So it takes the fields from "Prepare" again, without the alert-only fields.
// Output: the item "Log" (SUB · Log Automation Event) writes to automation_logs.

const { alert, text, ...entry } = $('Prepare').first().json;
return [{ json: entry }];
