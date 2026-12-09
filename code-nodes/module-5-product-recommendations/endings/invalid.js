// Ending: invalid. Runs on the false output of "Request valid?": the request was missing a field or had a bad
// value, so nothing was stored. → "Reply" (400) → SUB · Finish run (rejected).
const v = $('Validate request').first().json;

return [{
  json: {
    outcome: 'rejected',
    workflow_name: 'product-recommendations',
    event_type: 'recommendation/request',
    execution_reference: $execution.id,
    error_message: 'Invalid request: ' + v.errors.join('; '),
    details: { request_id: v.req?.request_id || null, errors: v.errors },
    event_row_id: null,
    event_status: null,
    status_code: 400,
    body: { status: 'invalid', errors: v.errors },
  },
}];
