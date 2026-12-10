'use strict';
// Tests for scripts/build-knowledge-json.js and the demo policies in ai/knowledge-base/
//   node --test "tests/module-2/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const { buildKnowledgeDocs } = require(path.join(ROOT, 'scripts', 'build-knowledge-json.js'));
const docs = buildKnowledgeDocs(path.join(ROOT, 'ai', 'knowledge-base'));
const bySlug = Object.fromEntries(docs.map((d) => [d.slug, d]));

test('knowledge: 7 documents with the expected slugs', () => {
  assert.deepEqual(docs.map((d) => d.slug),
    ['cancellation', 'faq', 'payments', 'refunds', 'returns', 'shipping', 'store-info']);
});

test('knowledge: every doc has a title, a category and at least one ## section', () => {
  for (const d of docs) {
    assert.match(d.slug, /^[a-z]+(-[a-z]+)*$/, d.slug);
    assert.ok(d.title.length > 3, `${d.slug}: title`);
    assert.ok(d.category.length > 2, `${d.slug}: category`);
    assert.match(d.content, /^## \S/m, `${d.slug}: no ## section`);
    assert.doesNotMatch(d.content, /^# /m, `${d.slug}: the # title line must not be in content`);
  }
});

test('knowledge: every doc says it is demo text for a fictional store', () => {
  for (const d of docs) assert.match(d.content, /demo text for a fictional store/i, d.slug);
});

test('knowledge: returns window is 30 days (same as settings.return_window_days)', () => {
  assert.match(bySlug.returns.content, /\b30 days\b/);
});

test('knowledge: the return window counts from the order date, like Module 3 (not from delivery)', () => {
  assert.match(bySlug.returns.content, /30 days of the order date/);
  assert.doesNotMatch(bySlug.returns.content, /days of delivery/);
});

test('knowledge: refunds are always reviewed by a person', () => {
  assert.match(bySlug.refunds.content, /reviewed by a (person|member of our team)/i);
});

test('knowledge: no prices in rupees (prices come from the database)', () => {
  for (const d of docs) assert.doesNotMatch(d.content, /₹|\bRs\.?\s?\d|\bINR\s?\d/, d.slug);
});
