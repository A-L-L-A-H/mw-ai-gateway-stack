export interface Pagination {
  limit: number;
  offset: number;
}

/**
 * Clamps list query parameters. Default 50 rows, hard cap 1000 — an unbounded
 * list is a denial-of-service vector once a tenant has months of history.
 */
export function parsePagination(query: unknown): Pagination {
  const raw = (query ?? {}) as { limit?: unknown; offset?: unknown };
  const limit = Number(raw.limit);
  const offset = Number(raw.offset);
  return {
    limit: Number.isFinite(limit) ? Math.min(1000, Math.max(1, Math.trunc(limit))) : 50,
    offset: Number.isFinite(offset) ? Math.max(0, Math.trunc(offset)) : 0,
  };
}
