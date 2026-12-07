'use strict';
// Retrieval quality check for the Qdrant collection support_kb (run after workflow 2a).
// For each sample question: embed it with bge-m3 on Ollama, ask Qdrant for the top 3 chunks, and check
// that the best match comes from the expected source. Read-only: nothing is written anywhere.
//
//   node tests/module-2/retrieval-check.js
//
// Uses the ports published on localhost (Ollama 11434, Qdrant 6333).
const OLLAMA = process.env.OLLAMA_URL || 'http://localhost:11434';
const QDRANT = process.env.QDRANT_URL || 'http://localhost:6333';
const COLLECTION = 'support_kb';

const CASES = [
  ['What is your return policy?', 'policy:returns'],
  ['return policy kya hai?', 'policy:returns'],
  ["Do you offer refunds if I don't like the product?", 'policy:refunds'],
  ['How can I cancel my order?', 'policy:cancellation'],
  ['Which payment methods do you take?', 'policy:payments'],
  ['Does the AuraSound headphone have noise cancellation?', 'product:AuraSound Wireless Headphones'],
  ['Do you deliver to Guwahati?', 'policy:shipping'],
];

async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${url} -> ${r.status} ${await r.text()}`);
  return r.json();
}

// n8n's Qdrant node stores LangChain-style payloads: { content, metadata: {...} }
const label = (p) => {
  const m = p.metadata || p;
  return m.source_type === 'product' ? `product:${m.title}` : `policy:${m.slug}`;
};

(async () => {
  let failed = 0;
  for (const [question, expected] of CASES) {
    const { embeddings } = await post(`${OLLAMA}/api/embed`, { model: 'bge-m3', input: question });
    const res = await post(`${QDRANT}/collections/${COLLECTION}/points/query`,
      { query: embeddings[0], limit: 3, with_payload: true });
    const top = res.result.points.map((pt) => `${label(pt.payload)} (${pt.score.toFixed(3)})`);
    const ok = label(res.result.points[0].payload) === expected;
    if (!ok) failed += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${question}\n      expected ${expected}\n      got      ${top.join(' | ')}`);
  }
  console.log(failed ? `\n${failed} of ${CASES.length} FAILED` : `\nALL ${CASES.length} PASSED`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(2); });
