// Ending: run done. Runs once per check: from the done output of "Loop over carts", or from the false output of
// "Any due?" (nothing due). → SUB · Finish run (error: Slack alert first, then log).
//   success  every claimed reminder was sent and recorded (or nothing was due); AI off counts as success
//   partial  an email failed after its 3 tries, or the template replaced an AI opening that failed or was unsafe
//   error    a reminder could not be claimed or its result could not be saved (the database needs a look)
// Details carry counts only, never emails, names or message text.
const closed = $('Close finished carts').first().json;
const due = $('Find due carts').all().filter((i) => i.json.cart_row_id != null).length;
const items = $input.all().map((i) => i.json).filter((j) => j.claimed !== undefined || j.error !== undefined);

const errText = (e) => (typeof e === 'string' ? e : (e && (e.message || e.description)) || 'unknown error');
const claimErrors = items.filter((j) => j.error !== undefined).map((j) => errText(j.error));
const done = items.filter((j) => j.claimed === true);
const notClaimed = items.filter((j) => j.claimed === false && j.error === undefined).length;
const recordErrors = done.filter((j) => !j.record_ok).map((j) => j.record_error);
const failed = done.filter((j) => !j.email_ok);
const aiFailed = done.filter((j) => j.ai === 'failed').length;
const aiRejected = done.filter((j) => j.ai === 'rejected').length;

const details = {
  closed: { recovered: closed.recovered ?? 0, exhausted: closed.exhausted ?? 0,
    cancelled_no_consent: closed.cancelled_no_consent ?? 0, cancelled_no_email: closed.cancelled_no_email ?? 0 },
  due,
  claimed: done.length,
  not_claimed: notClaimed,
  sent: done.filter((j) => j.email_ok).length,
  failed: failed.length,
  template_used: done.filter((j) => j.writer === 'template').length,
  ai_failed: aiFailed,
  ai_rejected: aiRejected,
  problems: [...new Set(done.flatMap((j) => j.problems || []))].slice(0, 10),
  is_simulated: ($env.APP_MODE || 'mock') !== 'live',
};

const messages = [];
let outcome = 'success';
if (claimErrors.length) messages.push(`Claiming ${claimErrors.length} reminder(s) failed: ${claimErrors[0]}`);
if (recordErrors.length) messages.push(`Saving ${recordErrors.length} reminder result(s) failed: ${recordErrors[0]}`);
if (messages.length) outcome = 'error';
// Security fix L1: SMTP errors often contain the recipient's address; mask it (n***@example.com) before it is logged.
const maskEmails = (t) => String(t).replace(/([^\s@<>"'(),;:])[^\s@<>"'(),;:]*@([^\s@<>"'(),;:]+)/g, '$1***@$2');
if (failed.length) messages.push(`${failed.length} reminder email(s) failed after 3 tries: ${maskEmails(failed[0].email_error)}`);
if (aiFailed + aiRejected) {
  messages.push(`The template replaced ${aiFailed + aiRejected} AI opening(s) (${aiFailed} AI failure(s), ${aiRejected} rejected)`);
}
if (outcome !== 'error' && messages.length) outcome = 'partial';

return [{
  json: {
    workflow_name: 'cart-recovery',
    event_type: 'abandoned_cart/check',
    outcome,
    execution_reference: $execution.id,
    error_message: messages.length ? messages.join('; ') : null,
    details,
    event_row_id: null,      // a scheduled check has no processed_events row
    event_status: null,
    status_code: null,       // no webhook reply
    body: null,
  },
}];
