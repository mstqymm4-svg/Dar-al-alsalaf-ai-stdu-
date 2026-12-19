import DOMPurify from "dompurify";

const SANITIZE_CONFIG = {
  USE_PROFILES: { html: true, svg: false, svgFilters: false },
  FORBID_TAGS: [
    "script",
    "iframe",
    "object",
    "embed",
    "applet",
    "form",
    "input",
    "textarea",
    "select",
    "button",
    "meta",
    "base",
    "link",
    "foreignObject",
  ],
  FORBID_ATTR: [
    "onerror",
    "onload",
    "onclick",
    "ondblclick",
    "onmousedown",
    "onmouseup",
    "onmouseover",
    "onmousemove",
    "onmouseout",
    "onmouseenter",
    "onmouseleave",
    "onfocus",
    "onblur",
    "onchange",
    "onsubmit",
    "onkeydown",
    "onkeyup",
    "onkeypress",
    "onanimationstart",
    "ontransitionend",
    "formaction",
    "xlink:href",
  ],
  ALLOW_DATA_ATTR: false,
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
};

/**
 * Sanitizes custom HTML/SVG fragments (such as hero_custom_html or custom effect layers)
 * to prevent Stored XSS while preserving safe layout and styling markup.
 */
export function sanitizeHtml(dirty) {
  if (!dirty || typeof dirty !== "string") return "";
  try {
    return DOMPurify.sanitize(dirty, SANITIZE_CONFIG);
  } catch {
    return "";
  }
}
