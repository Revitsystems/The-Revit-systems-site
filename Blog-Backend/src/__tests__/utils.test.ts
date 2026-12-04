import { sanitize, sanitizeHtml } from "@/utils/sanitize.js";
import {
  isValidEmail,
  isValidHttpUrl,
  isValidUuid,
} from "@/utils/validate.js";
import { parsePagination } from "@/utils/pagination.js";

describe("sanitize & sanitizeHtml", () => {
  it("strips dangerous tags while preserving plain characters", () => {
    const out = sanitize('AT&T <script>alert(1)</script><img src=x onerror=alert(1)> <b>News</b>');
    expect(out).toBe("AT&T  News");
  });

  it("strips scripts, event handlers, and javascript: URIs from rich HTML", () => {
    const dirty =
      '<p>Hello <strong>world</strong></p><script>alert(1)</script><img src="https://example.com/a.png" onerror="alert(1)"><a href="javascript:alert(1)">bad</a><a href="https://revitsystems.org">ok</a>';
    const clean = sanitizeHtml(dirty);
    expect(clean).toContain("<p>Hello <strong>world</strong></p>");
    expect(clean).toContain('src="https://example.com/a.png"');
    expect(clean).toContain('href="https://revitsystems.org"');
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("onerror");
    expect(clean).not.toContain("javascript:");
  });
});

describe("validators & pagination", () => {
  it("validates UUIDs, emails, and http/https URLs", () => {
    expect(isValidUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);

    expect(isValidEmail("user@revitsystems.org")).toBe(true);
    expect(isValidEmail("bad-email")).toBe(false);

    expect(isValidHttpUrl("https://res.cloudinary.com/demo/image.png")).toBe(true);
    expect(isValidHttpUrl("javascript:alert(1)")).toBe(false);
  });

  it("clamps invalid, negative, and oversized pagination parameters", () => {
    expect(parsePagination({ query: {} }, 10)).toEqual({ limit: 10, offset: 0 });
    expect(parsePagination({ query: { limit: "500", offset: "-5" } }, 10)).toEqual({
      limit: 100,
      offset: 0,
    });
    expect(parsePagination({ query: { limit: "25", offset: "50" } }, 10)).toEqual({
      limit: 25,
      offset: 50,
    });
  });
});
