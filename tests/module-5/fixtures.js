'use strict';
// Shared test data for Module 5: candidates shaped exactly like "Find matching products" returns them
// (real catalogue values), and helpers to build the node stubs.
const product = (id, title, category, price, stock, over_budget = false, tags = []) => ({
  id, shopify_product_id: 8000000000 + id, title, category, price, currency: 'INR', stock, low_stock_threshold: 10,
  url: `https://mock-store.local/products/${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')}`,
  specs: {}, tags, over_budget,
});

const P = {
  sneakers: product(8, 'Everyday Sneakers', 'Footwear', 1999, 60, false, ['sneakers', 'casual', 'lifestyle']),
  lite: product(5, 'Stride Lite Running Shoes', 'Footwear', 2499, 25, false, ['running', 'shoes', 'lightweight', 'road']),
  trail: product(7, 'Trail Running Shoes', 'Footwear', 3799, 14, true, ['running', 'shoes', 'trail', 'outdoor']),
  max: product(6, 'Stride Max Cushion Running Shoes', 'Footwear', 4299, 8, true, ['running', 'shoes', 'cushioned', 'long-distance']),
  socks: product(15, 'Running Socks (3-pack)', 'Accessories', 449, 90, false, ['socks', 'running', 'accessories']),
  bands: product(11, 'Resistance Bands Set', 'Fitness', 699, 120, false, ['resistance-bands', 'strength', 'home-workout', 'travel']),
  mat: product(9, 'Yoga Mat (6mm)', 'Fitness', 899, 75, false, ['yoga', 'mat', 'home-workout']),
};

const SETTINGS = { over_budget_percent: 10, max_over_budget_picks: 1, max_candidates: 500 };

// A Qdrant query response: [product, score] pairs
const qdrant = (pairs) => ({
  result: { points: pairs.map(([p, score]) => ({ id: `pt-${p.id}`, score, payload: { metadata: { product_id: p.shopify_product_id } } })) },
  status: 'ok',
});

module.exports = { product, P, SETTINGS, qdrant };
