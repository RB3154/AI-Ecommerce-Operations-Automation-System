// Module 2a · Build Knowledge Base
// n8n node: "Build chunks" (Code node, Mode: Run Once for All Items)
// Input: one item per source from "Get knowledge sources" (kind = policy | product).
// Output: one item per chunk: { text, source_type, slug, product_id, title, chunk_id }.
//   - a policy becomes one chunk per "## " section, headed "<Doc title> · <Section>"
//   - a product becomes one chunk: title, category, description, specs, tags
// Price and stock are never put in a chunk: they change, and the assistant reads them live from Postgres.

const out = [];

for (const { json } of $input.all()) {
  const s = json.source || json;              // the Postgres node returns each row as { source: {...} }
  if (s.kind === 'policy') {
    const sections = String(s.content || '').split(/^## /m).slice(1);
    let n = 0;
    for (const section of sections) {
      const [heading, ...rest] = section.split('\n');
      const body = rest.join('\n').trim();
      if (!body) continue;                    // a heading with no text adds nothing searchable
      n += 1;
      out.push({ json: {
        text: `${s.title} · ${heading.trim()}\n${body}`,
        source_type: 'policy', slug: s.slug, product_id: null, title: s.title,
        chunk_id: `policy:${s.slug}:${n}`,
      } });
    }
  } else if (s.kind === 'product') {
    const specs = Object.entries(s.specs || {})
      .map(([k, v]) => `- ${k.replace(/_/g, ' ')}: ${Array.isArray(v) ? v.join(', ') : v}`);
    const lines = [`${s.title} (${s.category})`, s.description || ''];
    if (specs.length) lines.push('Specifications:', ...specs);
    if ((s.tags || []).length) lines.push(`Tags: ${s.tags.join(', ')}`);
    out.push({ json: {
      text: lines.filter(Boolean).join('\n'),
      source_type: 'product', slug: null, product_id: s.shopify_product_id, title: s.title,
      chunk_id: `product:${s.shopify_product_id}`,
    } });
  }
}

return out;
