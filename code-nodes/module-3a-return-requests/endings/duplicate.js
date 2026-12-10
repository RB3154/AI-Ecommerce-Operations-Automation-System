// Ending: duplicate. Runs on the true output of "Already received?" (Check duplicate found the reference) or
// on the false output of "Saved as new?" (Save request: duplicate at the same moment, or this item already has
// an open return). Nothing changes. → "Reply" (200) → SUB · Finish run (skipped).
// The stored statuses go back only to the same customer; anyone else learns nothing.
const d = $input.first().json;
const req = $('Validate request').first().json.req;

let body;
if (d.save_result === 'open_return') {
  body = { status: 'already_open', message: 'A return for this item is already open.' };
} else if (d.same_owner === true) {
  body = { status: 'duplicate', eligibility_status: d.eligibility_status, approval_status: d.approval_status, refund_status: d.refund_status };
} else {
  body = { status: 'duplicate', message: 'We already received this request.' };
}

return [{
  json: {
    outcome: 'skipped',
    workflow_name: 'return-requests',
    event_type: 'return/request',
    execution_reference: $execution.id,
    error_message: null,
    details: { request_reference: req.request_reference, result: body.status },
    event_row_id: null,
    event_status: null,
    status_code: 200,
    body,
  },
}];
