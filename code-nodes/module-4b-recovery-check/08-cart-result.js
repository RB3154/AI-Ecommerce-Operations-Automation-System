// Module 4b · Recovery check, Stage 5
// n8n node: "Cart result" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Runs at the end of each pass of "Loop over carts" (one cart per pass), after "Record result"; its item goes
// back into the loop, and the loop's done output hands every cart's result to "Ending: run done".
// Inside a one-cart pass, $('Build email').first() and $('Send email').first() are this cart's.
// No email address or message text is passed on (they would end up in the log).

const b = $('Build email').first().json;
const sent = $('Send email').first().json;
const r = $input.first().json;               // the "Record result" row, an error item, or {} (no row)

const errText = (e) => (typeof e === 'string' ? e : (e && (e.message || e.description)) || 'unknown error');
const emailOk = sent.error === undefined;
let recordError = null;
if (r.error !== undefined) recordError = errText(r.error);
else if (!r.message_status) recordError = 'nothing recorded (message no longer sending)';

return [{
  json: {
    claimed: true,
    cart_row_id: b.cart_row_id,
    attempt_number: b.attempt_number,
    writer: b.writer,
    ai: b.ai,
    problems: b.problems || [],
    email_ok: emailOk,
    email_error: emailOk ? null : errText(sent.error),
    record_ok: recordError === null,
    record_error: recordError,
    recovery_status: r.recovery_status ?? null,
  },
}];
