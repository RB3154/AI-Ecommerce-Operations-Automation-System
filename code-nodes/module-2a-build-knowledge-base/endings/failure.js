// Ending: failure. → SUB · Finish run (error: Slack alert first, then log). Fed by four places:
//   1. Error output of "Get knowledge sources"   → step "reading sources"
//   2. Error output of "Check Ollama ready"       → step "checking Ollama (nothing deleted)"
//   3. Error output of "Clear old vectors" / "Insert into Qdrant" / "Count stored points" → "embedding/storing"
//   4. False branch of "All chunks stored?"       → step "verifying storage" (Qdrant holds fewer points than chunks)
// After step 3 or 4 the old collection may be gone, so a person must be told (Slack alert) and it must be in the logs.
const e = $input.first().json;

// Which nodes ran? In n8n, $('X').all() throws when X hasn't run in this execution.
const ran = (name) => { try { $(name).all(); return true; } catch (err) { return false; } };
const chunks = ran('Build chunks') ? $('Build chunks').all().length : null;   // null = the cards were never cut

const pointsStored = typeof e.result?.count === 'number' ? e.result.count : null;

// n8n hands errors over in different shapes: {message}, {error: "msg"} or {error: {message, description}}.
const err = typeof e.error === 'string' ? { message: e.error } : (e.error || {});
const reasonParts = [e.message, err.message, err.description].filter(Boolean);
const reason = [...new Set(reasonParts)].join(': ') || 'unknown error';

let step, message;
if (chunks === null) {
  step = 'reading sources';
} else if (pointsStored !== null) {
  step = 'verifying storage';
  message = `Qdrant holds ${pointsStored} points, expected ${chunks}`;
} else if (!ran('Clear old vectors')) {
  step = 'checking Ollama (nothing deleted)';
} else {
  step = 'embedding/storing';
}

const details = { collection: 'support_kb', chunks_prepared: chunks, embedding_model: 'bge-m3' };
if (pointsStored !== null) details.points_stored = pointsStored;

return [{
  json: {
    workflow_name: 'knowledge-base',
    event_type: 'manual/rebuild',
    outcome: 'error',
    execution_reference: $execution.id,
    error_message: `Knowledge base rebuild failed while ${step}: ${message ?? reason}`,
    details,
    event_row_id: null,
    event_status: null,
  },
}];
