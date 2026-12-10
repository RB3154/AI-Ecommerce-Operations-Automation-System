// Ending: not found. Runs on the false output of "Order found?": no order with this number for this email, or
// the SKU is not in it. Both get the SAME answer, so nobody can find out whether someone else's order exists.
// No row is stored. → "Reply" (404) → SUB · Finish run (rejected).
const req = $('Validate request').first().json.req;
const o = $input.first().json;
return [{
  json: {
    outcome: 'rejected',
    workflow_name: 'return-requests',
    event_type: 'return/request',
    execution_reference: $execution.id,
    error_message: o.order_row_id ? 'SKU not in the order' : 'Order not found for this customer',
    details: { request_reference: req.request_reference, order_number: req.order_number, sku: req.sku },
    event_row_id: null,
    event_status: null,
    status_code: 404,
    body: { status: 'not_found', message: "We couldn't find that order and product on your account. Please check the order number." },
  },
}];
