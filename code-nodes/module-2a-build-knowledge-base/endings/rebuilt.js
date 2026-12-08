// Ending: rebuilt. Runs on the true output of "All chunks stored?" (Qdrant holds one point per chunk). → SUB · Finish run.
// The counts come from "Build chunks" (code), never from an AI.
const chunks = $('Build chunks').all().map((i) => i.json);
const count = (type) => chunks.filter((c) => c.source_type === type).length;

return [{
  json: {
    workflow_name: 'knowledge-base',
    event_type: 'manual/rebuild',
    outcome: 'success',
    execution_reference: $execution.id,
    error_message: null,
    details: {
      collection: 'support_kb',
      chunks: chunks.length,
      policy_chunks: count('policy'),
      product_chunks: count('product'),
      embedding_model: 'bge-m3',
    },
    event_row_id: null,      // a manual run has no webhook delivery to close
    event_status: null,
  },
}];
