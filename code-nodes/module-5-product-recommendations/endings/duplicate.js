// Ending: duplicate. Runs on the false output of "Request is new?": the same request_id came in again (double
// click, retry), so it was not processed a second time. The stored reply is returned only to the same owner
// ("Save request" gives previous_reply only then); anyone else gets a plain message with no content.
// (A request stuck at 'received' for over 5 minutes is NOT a duplicate: "Save request" lets it run again.)
// → "Reply" (200) → SUB · Finish run (skipped).
const v = $('Validate request').first().json;
const s = $('Save request').first().json;          // { request_row_id, is_new: false, previous_reply, previous_status }

return [{
  json: {
    outcome: 'skipped',
    workflow_name: 'product-recommendations',
    event_type: 'recommendation/request',
    execution_reference: $execution.id,
    error_message: null,
    details: { request_id: v.req.request_id, request_row_id: s.request_row_id, previous_status: s.previous_status },
    event_row_id: null,
    event_status: null,
    status_code: 200,
    body: s.previous_reply
      ? { status: 'duplicate', previous_status: s.previous_status, reply: s.previous_reply }
      : { status: 'duplicate', message: 'We already received this request.' },
  },
}];
