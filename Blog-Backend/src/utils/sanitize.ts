import createDOMPurify from "dompurify";
import { JSDOM } from "jsdom";

const window = new JSDOM("").window;
const DOMPurify = createDOMPurify(window as any);

const ALLOWED_POST_TAGS = [
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "h1",
  "h2",
  "h3",
  "h4",
  "ol",
  "ul",
  "li",
  "blockquote",
  "pre",
  "code",
  "a",
  "img",
  "span",
  "div",
];

const ALLOWED_POST_ATTRS = [
  "href",
  "target",
  "rel",
  "src",
  "alt",
  "title",
  "class",
  "width",
  "height",
];

/**
 * Strips all HTML tags from plain-text inputs (names, titles, comments, etc.)
 * while preserving literal characters like "&" without HTML-entity corruption.
 */
export const sanitize = (text: string): string => {
  const fragment = DOMPurify.sanitize(text, {
    ALLOWED_TAGS: [],
    ALLOWED_ATTR: [],
    RETURN_DOM_FRAGMENT: true,
  });
  return (fragment.textContent || "").trim();
};

/**
 * Sanitizes rich-text HTML (e.g., Quill blog post bodies) to allow safe
 * formatting tags and http/https links/images while removing scripts,
 * event handlers, and javascript: URIs.
 */
export const sanitizeHtml = (html: string): string => {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ALLOWED_POST_TAGS,
    ALLOWED_ATTR: ALLOWED_POST_ATTRS,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
  });
};
