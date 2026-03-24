/**
 * In-memory transaction store.
 * Single source of truth for all payment state.
 */

const transactions = new Map();

function get(requestId) {
  return transactions.get(requestId) || null;
}

function set(requestId, data) {
  transactions.set(requestId, data);
}

function update(requestId, patch) {
  const existing = transactions.get(requestId);
  if (!existing) return null;
  const updated = { ...existing, ...patch };
  transactions.set(requestId, updated);
  return updated;
}

function clear() {
  const count = transactions.size;
  transactions.clear();
  return count;
}

function getAll() {
  return Array.from(transactions.values()).sort((a, b) => b.createdAt - a.createdAt);
}

function size() {
  return transactions.size;
}

module.exports = { get, set, update, clear, getAll, size };
