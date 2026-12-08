import assert from "node:assert/strict";
import test from "node:test";
import { escapeCsvCell, escapeXml, sanitizeText } from "../src/sanitize.mjs";

test("sanitizeText strips Unicode BiDi/RTL overrides, zero-width chars, and control bytes", () => {
  const dirty = "\u202ESPOOF\u2066\u200B  Token\u0007\nName\uFEFF ";
  assert.equal(sanitizeText(dirty), "SPOOF Token Name");
});

test("sanitizeText clamps maxLength and returns fallback for empty/null values", () => {
  assert.equal(sanitizeText(null, { fallback: "UNKNOWN" }), "UNKNOWN");
  assert.equal(sanitizeText("   \u202E  ", { fallback: "EMPTY" }), "EMPTY");
  assert.equal(sanitizeText("ABCDEFGHIJKLMNOPQRSTUVWXYZ", { maxLength: 10 }), "ABCDEFGHIJ");
});

test("escapeXml strips BiDi chars and escapes XML/SVG injection characters", () => {
  const payload = '\u202E<script>alert("xss")</script> & \'test\'';
  const escaped = escapeXml(payload);
  assert.equal(escaped.includes("<script>"), false);
  assert.equal(escaped.includes("\u202E"), false);
  assert.equal(escaped, "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;test&#39;");
});

test("escapeCsvCell neutralizes spreadsheet formula prefixes and quotes commas", () => {
  assert.equal(escapeCsvCell("=CMD|'/C calc'!A0"), "'=CMD|'/C calc'!A0");
  assert.equal(escapeCsvCell("Solana, Inc."), '"Solana, Inc."');
  assert.equal(escapeCsvCell('Quote "test"'), '"Quote ""test"""');
});
