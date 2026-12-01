// Classify order: fixed business rules, no AI.
// Answers two questions about the order that was just saved:
//   1. What kind of order is it? (ready to fulfil / awaiting payment / needs review)
//   2. Should the customer get a confirmation email?
// Input: the row returned by "Save customer + order" (passed through "Respond 200 Accepted").

const saved = $input.first().json;
const o = $('Validate & normalise order').first().json.order;
const store = saved.store || {};
const rules = saved.order_rules || {};
const highValueThreshold = Number(rules.high_value_threshold ?? 10000);

// Payment status -> what we do with the order.
const CLASSES = {
  paid:               { order_class: 'ready_to_fulfil',  label: 'Ready to fulfil',                       send_email: true  },
  authorized:         { order_class: 'ready_to_fulfil',  label: 'Ready to fulfil (payment authorised)',  send_email: true  },
  pending:            { order_class: 'awaiting_payment', label: 'Awaiting payment',                      send_email: true  },
  partially_paid:     { order_class: 'awaiting_payment', label: 'Partially paid',                        send_email: true  },
  partially_refunded: { order_class: 'needs_review',     label: 'Needs review (refund on a new order)',  send_email: false },
  refunded:           { order_class: 'needs_review',     label: 'Needs review (already refunded)',       send_email: false },
  voided:             { order_class: 'needs_review',     label: 'Needs review (payment voided)',         send_email: false },
};
// Any status we don't recognise (or a missing one) goes to a human, and no email is sent.
const UNKNOWN = { order_class: 'needs_review', label: `Needs review (unknown payment status: ${o.payment_status ?? 'missing'})`, send_email: false };

const cls = CLASSES[o.payment_status] || UNKNOWN;
const isHighValue = Number(o.total_amount) >= highValueThreshold;

return [{
  json: {
    order_db_id: saved.order_db_id,
    customer_db_id: saved.customer_db_id,
    is_new_customer: saved.is_new_customer,
    order_class: cls.order_class,
    class_label: cls.label,
    send_customer_email: cls.send_email,
    is_high_value: isHighValue,
    high_value_threshold: highValueThreshold,
    store_name: store.name || 'our store',
    support_email: store.support_email || 'support@mock-store.local',
    first_name: o.customer.first_name,
    item_titles: o.line_items.map((li) => li.title),
  },
}];
