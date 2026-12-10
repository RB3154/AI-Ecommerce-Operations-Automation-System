// Ending: invalid. Runs on the false output of "Request valid?": the request was not stored.
// → "Reply" (400) → SUB · Finish run (rejected).
const v = $input.first().json;
return [{
  json: {
    outcome: 'rejected',
    workflow_name: 'return-requests',
    event_type: 'return/request',
    execution_reference: $execution.id,
    error_message: 'Invalid return request: ' + v.errors.join('; '),
    details: { request_reference: v.req?.request_reference || null, errors: v.errors },
    event_row_id: null,
    event_status: null,
    status_code: 400,
    body: { status: 'invalid', errors: v.errors },
  },
}];
