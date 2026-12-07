-- Module 2a · Build Knowledge Base
-- n8n node: "Get knowledge sources" (Postgres, Execute Query, no parameters)
-- One row per source for "Build chunks":
--   kind = policy:  slug, category, title, content          (from knowledge_documents)
--   kind = product: shopify_product_id, title, category, description, specs, tags (active products only)
-- Price and stock are deliberately NOT selected: they change all the time and are read live at question time.
SELECT json_build_object(
         'kind', 'policy', 'slug', slug, 'category', category, 'title', title, 'content', content
       ) AS source
FROM knowledge_documents
UNION ALL
SELECT json_build_object(
         'kind', 'product', 'shopify_product_id', shopify_product_id, 'title', title, 'category', category,
         'description', description,
         'specs', COALESCE(product_data -> 'specs', '{}'::jsonb),
         'tags',  COALESCE(product_data -> 'tags', '[]'::jsonb)
       )
FROM products
WHERE status = 'active';
