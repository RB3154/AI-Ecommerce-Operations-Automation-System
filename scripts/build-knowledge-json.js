'use strict';
// Turns the demo policy documents in ai/knowledge-base/*.md into mock-data/knowledge-documents.json,
// which database/seed.sql and the Module 2 migration load into the knowledge_documents table.
//
//   node scripts/build-knowledge-json.js
//
// Each .md file: first line "# Title", second line "Category: <name>", then "## " sections.
const fs = require('node:fs');
const path = require('node:path');

function parseDoc(slug, text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const title = (lines[0].match(/^# (.+)$/) || [])[1];
  const category = (lines[1].match(/^Category: (\S+)$/) || [])[1];
  if (!title || !category) throw new Error(`${slug}.md must start with "# Title" and "Category: <name>"`);
  return { slug, category, title: title.trim(), content: lines.slice(2).join('\n').trim() };
}

function buildKnowledgeDocs(dir) {
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => parseDoc(path.basename(f, '.md'), fs.readFileSync(path.join(dir, f), 'utf8')));
}

module.exports = { buildKnowledgeDocs };

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  const docs = buildKnowledgeDocs(path.join(root, 'ai', 'knowledge-base'));
  const out = path.join(root, 'mock-data', 'knowledge-documents.json');
  fs.writeFileSync(out, JSON.stringify(docs, null, 2) + '\n');
  console.log(`wrote ${docs.length} documents to ${path.relative(root, out)}`);
}
