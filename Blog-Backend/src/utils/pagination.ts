export interface ParsedPagination {
  limit: number;
  offset: number;
}

/**
 * Parses ?limit=&offset= from a request, applying the same default
 * (limit 20, offset 0) that was previously copy-pasted into every
 * list endpoint (categoryController, commentController,
 * notificationController, postViewsController, userController...).
 *
 * postController.fetchPosts is the one outlier that defaults limit to
 * 10 instead of 20 — pass a defaultLimit override for cases like that
 * rather than re-deriving the whole block.
 */
export interface PaginationQueryLike {
  limit?: string | unknown;
  offset?: string | unknown;
}

export const parsePagination = (
  req: { query: PaginationQueryLike },
  defaultLimit = 20
): ParsedPagination => {
  const rawLimit = Number(req.query.limit);
  const rawOffset = Number(req.query.offset);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 100)
      : defaultLimit;
  const offset =
    Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
  return { limit, offset };
};

/**
 * The "did we get a full page back" heuristic used everywhere to decide
 * hasMore, without doing a separate COUNT(*) query.
 */
export const hasMorePage = (rowCount: number, limit: number): boolean =>
  rowCount === limit;
