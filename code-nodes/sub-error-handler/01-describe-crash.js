// SUB · Error Handler, Path A
// n8n node: "Describe the crash" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Input: the Error Trigger item, sent by n8n when a linked workflow's AUTOMATIC run fails:
//   { execution: { id, url, error: { message, stack }, lastNodeExecuted, mode }, workflow: { id, name } }
//   or, when the failure was inside a trigger node: { trigger: { error: { message } }, workflow: { id, name } }
// Output: one item describing the crash for "Record + release" and "Build alert".
// The error text is masked (emails) and cut to 300 characters: a Postgres error can contain a whole query.

const LOG_NAMES = {
  BXXFRoAGW2ISqNjw: 'order-management',
  m2aKnowledgeBas1: 'knowledge-base',
  m2bSupportFlow01: 'customer-support',
  m3aReturnsFlow01: 'return-requests',
  m3bRefundDecide1: 'refund-decision',
  m4aCartReceived1: 'cart-received',
  m4bCartRecover01: 'cart-recovery',
  m5RecommendFlw01: 'product-recommendations',
  '7utvIInyxWOTKjfS': 'inventory-update',
  '8Fo5Dhrh85jF2IyT': 'daily-inventory-report',
  m7BizReportFlow1: 'business-report',
};
const MAX_MESSAGE = 300;
const maskEmails = (t) => String(t).replace(/([^\s@<>"'(),;:])[^\s@<>"'(),;:]*@([^\s@<>"'(),;:]+)/g, '$1***@$2');

const item = $input.first().json;
const workflow = item.workflow || {};
const execution = item.execution || null;
const rawMessage = (execution && execution.error && execution.error.message)
  || (item.trigger && item.trigger.error && item.trigger.error.message)
  || 'Unknown error';
const message = maskEmails(String(rawMessage).replace(/\s+/g, ' ').trim()).slice(0, MAX_MESSAGE);

return [{
  json: {
    workflow_name: LOG_NAMES[workflow.id] || workflow.name || 'unknown workflow',
    n8n_workflow_id: workflow.id || null,
    n8n_workflow_name: workflow.name || null,
    execution_reference: execution && execution.id != null ? String(execution.id) : null,
    failed_node: (execution && execution.lastNodeExecuted) || null,
    error_message: message,
    is_trigger_failure: !execution,
    is_simulated: ($env.APP_MODE || 'mock').trim().toLowerCase() !== 'live',
  },
}];
