-- Module 2 migration for an EXISTING ecommerce database (fresh installs get this from schema.sql + seed.sql).
-- Safe to run more than once. Run as the admin user:
--   docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U db_admin -d ecommerce -f /database/migrations/2026-12-04-module-2.sql
\set ON_ERROR_STOP on
\set kb_json `cat /mock-data/knowledge-documents.json`

BEGIN;

CREATE TABLE IF NOT EXISTS knowledge_documents (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z]+(-[a-z]+)*$'),
  category    TEXT NOT NULL,
  title       TEXT NOT NULL,
  content     TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS knowledge_documents_updated_at ON knowledge_documents;
CREATE TRIGGER knowledge_documents_updated_at BEFORE UPDATE ON knowledge_documents
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Same least-privilege rule as every other table: read, insert, update; no delete.
GRANT SELECT, INSERT, UPDATE ON knowledge_documents TO ecommerce_app;
GRANT USAGE, SELECT ON SEQUENCE knowledge_documents_id_seq TO ecommerce_app;

INSERT INTO knowledge_documents (slug, category, title, content)
SELECT k.slug, k.category, k.title, k.content
FROM jsonb_to_recordset(:'kb_json'::jsonb) AS k(slug TEXT, category TEXT, title TEXT, content TEXT)
ON CONFLICT (slug) DO UPDATE
  SET category = EXCLUDED.category, title = EXCLUDED.title, content = EXCLUDED.content
  WHERE (knowledge_documents.category, knowledge_documents.title, knowledge_documents.content)
        IS DISTINCT FROM (EXCLUDED.category, EXCLUDED.title, EXCLUDED.content);

COMMIT;
