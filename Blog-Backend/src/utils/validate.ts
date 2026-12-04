const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Replaces the `if (!id || Array.isArray(id)) return res.status(400)...`
 * guard that was copy-pasted at the top of nearly every controller
 * function that reads a route param. Express route params are always
 * `string | string[] | undefined` (string[] only if the same param name
 * repeats in the path), so this narrows that down to a clean string.
 */
export const isValidRouteParam = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

export const isValidUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID_REGEX.test(value.trim());

export const isValidEmail = (value: unknown): value is string =>
  typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

export const isValidHttpUrl = (value: unknown): value is string => {
  if (typeof value !== "string" || value.trim().length === 0) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
};
