// Module 2b · AI Customer Support
// n8n node: "Escalation" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// A person takes over. Builds the fixed holding reply for the customer and the alert for the team's Slack.
// Reached from: "Decide route" (reason), later also the reply check (escalate_reason) and an AI error (no reason).
// Output: { reason, reply, slack_text }
// The holding reply is fixed text: no numbers, no promises. The decision is always a person's.

const MAX_IN_SLACK = 300;
const j = $input.first().json;
const reason = j.reason || j.escalate_reason || 'ai_unavailable';

const msg = $('Validate message').first().json.msg;
const conversationId = $('Save message').first().json.conversation_id;
const who = $('Get customer context').first().json.customer_name;

// Slack reads < > & as control characters (<!channel> pings everyone, <url|text> makes links): escape them.
const slackSafe = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const text = msg.message.length > MAX_IN_SLACK ? msg.message.slice(0, MAX_IN_SLACK) + '…' : msg.message;

const reply = 'Thanks for your message. A member of our team will look at it and get back to you soon.';

const slack_text = [
  ':raising_hand: *Support message needs a person* (simulated store)',
  `*Conversation:* #${conversationId}`,
  `*Customer:* ${who ? slackSafe(who) : 'guest'} (${slackSafe(msg.customer_email)})`,
  `*Reason:* ${slackSafe(reason)}`,
  `*Message:* ${slackSafe(text)}`,
].join('\n');

return [{ json: { reason, reply, slack_text } }];
