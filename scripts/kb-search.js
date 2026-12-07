'use strict';
// Read-only search of the Qdrant knowledge base support_kb, the same way the app searches it:
// the question is embedded with bge-m3 on Ollama, then Qdrant returns the closest chunks.
// Nothing is written anywhere. Used for debugging retrieval ("what does the KB say about X?").
//
//   node scripts/kb-search.js "What is your return policy?"
//   node scripts/kb-search.js "return policy kya hai?" --limit 5
//   node scripts/kb-search.js "headphones" --full      (print whole chunks, not a preview)
//
// Uses the ports published on localhost (Ollama 11434, Qdrant 6333); override with OLLAMA_URL / QDRANT_URL.
// Why not the Qdrant MCP: mcp-server-qdrant only reads its own format (named "fast-*" vector, "document"
// payload, FastEmbed models), while n8n stores support_kb as an unnamed bge-m3 vector + "content" payload.
const OLLAMA = process.env.OLLAMA_URL || 'http://localhost:11434';
const QDRANT = process.env.QDRANT_URL || 'http://localhost:6333';
const COLLECTION = 'support_kb';
const PREVIEW_CHARS = 300;

function parseArgs(argv) {
  const opts = { limit: 3, full: false, words: [] };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--full') opts.full = true;
    else if (argv[i] === '--limit') opts.limit = Number(argv[(i += 1)]);
    else opts.words.push(argv[i]);
  }
  opts.question = opts.words.join(' ').trim();
  return opts;
}

async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${url} -> ${r.status} ${await r.text()}`);
  return r.json();
}

(async () => {
  const { question, limit, full } = parseArgs(process.argv.slice(2));
  if (!question) {
    console.error('Usage: node scripts/kb-search.js "your question" [--limit N] [--full]');
    process.exit(2);
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
    console.error('--limit must be a whole number from 1 to 20');
    process.exit(2);
  }

  let embeddings;
  try {
    ({ embeddings } = await post(`${OLLAMA}/api/embed`, { model: 'bge-m3', input: question }));
  } catch (e) {
    throw new Error(`Ollama (embedding) failed. Is the ollama container running? ${e.message}`);
  }
  let res;
  try {
    res = await post(`${QDRANT}/collections/${COLLECTION}/points/query`,
      { query: embeddings[0], limit, with_payload: true });
  } catch (e) {
    throw new Error(`Qdrant (search) failed. Is the qdrant container running and ${COLLECTION} built? ${e.message}`);
  }

  const points = res.result.points;
  console.log(`Question: ${question}\nTop ${points.length} of ${COLLECTION}:\n`);
  points.forEach((pt, i) => {
    // n8n's Qdrant node stores LangChain-style payloads: { content, metadata: {...} }
    const m = pt.payload.metadata || {};
    const source = m.source_type === 'product' ? `product: ${m.title}` : `policy: ${m.slug}`;
    const text = String(pt.payload.content || '').replace(/\s+/g, ' ').trim();
    const shown = full || text.length <= PREVIEW_CHARS ? text : `${text.slice(0, PREVIEW_CHARS)}…`;
    console.log(`${i + 1}. score ${pt.score.toFixed(3)}  ${source}  (chunk ${m.chunk_id ?? '?'})\n   ${shown}\n`);
  });
})().catch((e) => { console.error(e.message); process.exit(1); });
