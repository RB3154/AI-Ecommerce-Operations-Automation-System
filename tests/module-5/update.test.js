'use strict';
// Tests for code-nodes/module-5-product-recommendations/12-update-request.sql (real database, as ecommerce_app,
// rolled back). Params: $1 request_row_id, $2 status, $3 preferences, $4 candidate ids, $5 recommended ids,
// $6 reply, $7 problems (all JSON text).
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFile } = require('../module-2/pg');

const FILE = 'code-nodes/module-5-product-recommendations/12-update-request.sql';
const setup = `INSERT INTO recommendation_requests (external_request_id, session_id, customer_message)
               VALUES ('test-req-5-upd', 'test-sess-5', 'running shoes');`;
const ROW = { sql: "(SELECT id FROM recommendation_requests WHERE external_request_id = 'test-req-5-upd')" };
const after = `SELECT status, preferences, candidate_product_ids, recommended_product_ids, reply, problems
               FROM recommendation_requests WHERE external_request_id = 'test-req-5-upd'`;

test('update: stores status, preferences, id arrays, reply and problems; returns the row', () => {
  const { rows, after: a } = queryFile(FILE, { setup, after, params: [ROW, 'answered', '{"category":"Footwear"}', '[8,5,7]', '[5,8]',
    '{"status":"answered","message":"Here you go."}', '["ranking_degraded"]'] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'answered');
  assert.equal(typeof rows[0].request_row_id, 'number');
  assert.deepEqual(a[0], {
    status: 'answered', preferences: { category: 'Footwear' }, candidate_product_ids: [8, 5, 7],
    recommended_product_ids: [5, 8], reply: { status: 'answered', message: 'Here you go.' }, problems: ['ranking_degraded'],
  });
});

test('update: empty lists are stored as empty arrays', () => {
  const { after: a } = queryFile(FILE, { setup, after, params: [ROW, 'no_match', '{}', '[]', '[]', '{"status":"no_match"}', '[]'] });
  assert.deepEqual(a[0].candidate_product_ids, []);
  assert.deepEqual(a[0].recommended_product_ids, []);
  assert.equal(a[0].status, 'no_match');
});

test('update: an unknown row id changes nothing and returns no row', () => {
  const rows = queryFile(FILE, { params: [-1, 'answered', '{}', '[]', '[]', '{}', '[]'] });
  assert.deepEqual(rows, []);
});
