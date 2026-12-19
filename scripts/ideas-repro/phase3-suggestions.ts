import { strict as assert } from "node:assert";
import { acceptSuggestions, placeGhosts, validSuggestions, type NodeSuggestion } from "../../app/ideas/suggestions";
import type { IdeaGraph } from "../../lib/ideas";
const graph: IdeaGraph = { nodes: [{ id: "1", kind: "root", body: "主题", x: 0, y: 0, collapsed: false, aiGenerated: false }], edges: [] };
const suggestion: NodeSuggestion = { id: "s", runId: 1, type: "node", kind: "idea", body: "短方向", parent: "1", reason: "主题延伸", label: "支持" };
let id = 0;
const accepted = acceptSuggestions(graph, [suggestion], placeGhosts(graph, [suggestion]), () => String(--id));
assert.equal(graph.nodes.length, 1);
assert.equal(accepted.nodes.length, 2);
assert.equal(accepted.edges[0].source, "1");
assert.equal(accepted.edges[0].label, "支持");
for (const body of ["# 文档", "第一行\n第二行", "**Markdown**", "字".repeat(61)]) {
  assert.equal(validSuggestions(graph, [{ ...suggestion, body }]).length, 1);
}
assert.equal(validSuggestions(graph, [{ ...suggestion, parent: "missing" }]).length, 0);
console.log("PASS correction removes duplicate frontend content gate; ghost-only preview, accepted parent/label and missing-parent protection retained (server document gate remains)");
