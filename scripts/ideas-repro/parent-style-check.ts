// Parent-side checks for the 2026-11-20 ideas changes: node styles/shapes and
// the explicit text-color fix. Pure functions only: no DB, no network.
import assert from "node:assert/strict";
import { defaultNodeStyle, nodePresentation, nodeShapes, nodeShapeIds, validNodeStyle } from "../../app/ideas/node-style";

// 1. Explicit text color must win (was silently replaced by the contrast helper).
assert.equal(nodePresentation({ textColor: "#FFFF00" }).color, "#FFFF00");
assert.equal(nodePresentation({ fillColor: "#FFFDF8", textColor: "#F5F5F5" }).color, "#F5F5F5");
// 2. Without an explicit text color the fill still drives readability.
assert.equal(nodePresentation({ fillColor: "#254F39" }).color, "#FFFFFF");
assert.equal(nodePresentation({ fillColor: "#FFFDF8" }).color, "#1F1B16");
assert.equal(nodePresentation({}).color, "var(--ink)");

// 3. Six shapes, each rendering a distinct outline.
assert.deepEqual(nodeShapeIds, ["rectangle", "rounded", "capsule", "ellipse", "note", "skew"]);
assert.equal(nodeShapes.length, 6);
assert.equal(nodePresentation({ shape: "rectangle" }).borderRadius, 0);
assert.equal(nodePresentation({ shape: "rounded" }).borderRadius, 6);
assert.equal(nodePresentation({ shape: "capsule" }).borderRadius, 999);
const ellipse = nodePresentation({ shape: "ellipse" });
assert.equal(ellipse.borderRadius, "50%"); assert.equal(ellipse.textAlign, "center"); assert.ok(ellipse.padding);
const note = nodePresentation({ shape: "note" });
assert.equal(note.borderRadius, "4px 22px 4px 4px");
const skew = nodePresentation({ shape: "skew" });
assert.match(String(skew.clipPath), /polygon/); assert.ok((skew.paddingInline ?? 0) >= 20);

// 4. Server-side validation accepts all six and rejects anything else.
for (const shape of nodeShapeIds) assert.equal(validNodeStyle({ shape }), true, shape);
assert.equal(validNodeStyle({ shape: "diamond" as never }), false);
assert.equal(validNodeStyle({ shape: "url(evil)" as never }), false);
assert.equal(validNodeStyle({ textColor: "#fff" }), false);
assert.equal(validNodeStyle({ fontSize: 29 }), false);
assert.equal(validNodeStyle({}), true);
assert.equal(defaultNodeStyle.shape, "rounded");

console.log("PASS node styles: explicit text color preserved; 6 shapes render distinctly; validation accepts 6 and rejects others");
