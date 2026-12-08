/**
 * Text sanitization, BiDi/RTL spoof stripping, XML/SVG escaping, and CSV cell safety.
 * AlphaRail Studio — SurviveSol
 */

// Unicode BiDi overrides/embeddings/isolates + zero-width + C0/C1 control chars
const BIDI_AND_CONTROL_RE =
  /[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/**
 * Strip Unicode BiDi/RTL spoof characters, invisible joiners, and control chars.
 * Normalizes whitespace and clamps length cleanly.
 */
export function sanitizeText(value, { maxLength = 96, fallback = "" } = {}) {
  if (value === null || value === undefined) return fallback;
  const cleaned = String(value)
    .replace(/[\r\n\t]+/g, " ")
    .replace(BIDI_AND_CONTROL_RE, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return fallback;
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength).trimEnd() : cleaned;
}

/**
 * Escape text safely for SVG/XML nodes and attributes after stripping BiDi/control chars.
 */
export function escapeXml(value, maxLength = 160) {
  const safe = sanitizeText(value, { maxLength, fallback: "" });
  return safe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Format a safe CSV cell (neutralizes spreadsheet formula prefixes and quotes commas/quotes/newlines).
 */
export function escapeCsvCell(value) {
  if (value === null || value === undefined) return "";
  let str = sanitizeText(value, { maxLength: 256, fallback: "" });
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
