# Ideas revision — 2026-11-19 continuation

Scope: the existing ten-item revision, not a redesign. Checks below were rerun in this continuation; no old-session result is counted. The parent's final independent checks and clean production build also passed; see the final verification addendum.

## Acceptance

Evidence directory: `scripts/ideas-repro/revision-evidence/`.

| # | Result | Implementation and observed assertions |
|---|---|---|
| 1 | PASS | Deterministic fermentation placement reserves bubble and title bounds; axes, original-position guide lines, links and tooltips retained. Browser fixture explicitly verifies counts 4, 8, …, 60 and equal maturity within 0.00001, then checks all 105 pairs of combined bubble/title rectangles are disjoint. A real bubble link opens its canvas. `ferment-desktop.png`, `ferment-360.png`. |
| 2 | PASS | One AI assistant heading, no separate “AI 生成选项” heading. Parent relation-word input, expand/brainstorm, layout scope, layout and both relation actions remain in that section. Browser count assertions; `minimap-1440.png`. |
| 3 | PASS | Parent-centered nearest-free-ring placement uses existing node measurements and reserved preview bounds. Service test covers eight collision-free candidates and existing obstacles. Browser checks five previews do not overlap, persisted graph is unchanged before acceptance, accepted coordinates exactly equal preview coordinates, and accepted node is within 1000 graph units of its parent. Selected parent ID reaches mock upstream. `review-auto-focus.png`. |
| 4 | PASS | Review identity transitions center the relevant node/edge, with bounded zoom and reduced-motion support. Real first/previous/next/accept/ignore interactions assert active ghost visibility. Editing candidate text after deliberate mouse pan leaves viewport unchanged. Relation review uses real previous/next and badge-click actions, asserting both endpoints are visible. `review-auto-focus.png`, `relation-review-arrows.png`. |
| 5 | PASS | Labeled fill/text color inputs, reset, strict server/draft `#RRGGBB` validation and contrast correction. Browser saves colors, reloads, resets and undoes to the exact styled node; failed POST followed by reload/restore/save retains local style draft. Invalid CSS rejected by service tests. `desktop-styles-arrows.png`. |
| 6 | PASS | Directional SVG markers on tree, link and suggestion edges. Browser inspects marker URLs and verifies path tips are outside targets, drags real handles to create a connection, drags target reconnect hit area, saves, checks persisted target and undoes. Suggestion badges remain present. `desktop-styles-arrows.png`, `relation-review-arrows.png`. |
| 7 | PASS | Width 140–420, font 12–28, rectangle/rounded/capsule. Real keyboard slider edits and shape selection persist; width measured after reload is 320 graph units. Reset/undo and failed-save draft recovery covered. Server rejects out-of-range values. Narrow-screen screenshot shows wrapped settings without page overflow. |
| 8 | PASS | Only root retains its theme badge; no AI kind control. Existing kind storage remains compatible and unchanged; service tests verify historical kind retention and AI-generated nodes normalize to idea. Browser asserts exactly one root badge and accepted node kind idea. |
| 9 | PASS | Document prompt includes full permitted graph, requires a content article and every nonempty node body. Server checks coverage, retries missing coverage once, rejects tool essays and unsafe context without saving documents. Browser generates complete article, checks missing-node/tool errors and unchanged document-row count, and checks escaped HTML. Generates versions 1→2, reloads and sees version 2. Service test explicitly rejects 501-node document request before upstream with zero document writes. `intro-rejection.png`, `ai-actions.log`. |
| 10 | PASS | Actual 390/360 captures verify MiniMap ≤92×62 CSS pixels, desktop width >150, no horizontal document overflow and no assistant/canvas overlap. `minimap-1440.png`, `minimap-390.png`, `minimap-360.png`. |

## Retained behavior

Browser exercised save/retry, undo, local draft restoration, expand, brainstorm, complete relations, judge relations, document groups, document version history and actual project-only promotion. Promotion is checked in temporary SQLite and its project backlink survives reload. Service regression checks retain private/team authorization, stale-version 409 behavior, layout previews/scopes, AI apply audit, credential isolation/redaction, all four document kinds, documents-only and combined project/document promotion.

## Fresh commands

| Command | Exit | Evidence |
|---|---|---|
| `npm run typecheck` | 0 | `typecheck.log`, `focused-exits.json` |
| `npm run verify:ideas` | 0 | `ideas.log`, `focused-exits.json` |
| `npm run verify:ai-actions` | 0 | `ai-actions.log`, `focused-exits.json` |
| `npx tsx scripts/verify-ai-ui.ts` | 0 | `chromium-run.log`, `chromium-exit.txt`, `results.json` |
| `npm run verify:personal-todos` | 0 | `personal-todos.log`, `personal-todos-exit.txt` |
| `npm run build` | 0 (parent) | `../revision-reviewer/build-clean.log`, `../revision-reviewer/final-exits.json` |

The final extended Chromium harness passed three consecutive runs (exit codes 0, 0, 0). Repeat logs: `chromium-repeat-2.log`, `chromium-repeat-3.log`; repeat exits: `chromium-repeat-exits.json`. After the last run, a separate listener check confirmed port 3112 was free. All owned browser/dev/mock processes are stopped and temporary fixtures removed.

`scripts/verify-ai-ui.ts` delegates to the isolated Chromium revision harness. There is no package script named `verify:ai-ui`; attempting that alias exited 1, then the actual file command was used without changing package configuration.

## Findings fixed during this continuation

- Initial browser navigation exceeded 30 seconds while Next compiled; navigation now allows 180 seconds without killing a compiling server.
- Range inputs cannot be meaningfully tested using text fill: replaced those operations with real Home/ArrowRight keyboard interactions.
- Screenshot review prompted explicit fixture cardinality/maturity assertions. These exposed a real preexisting correlated-count bug: Drizzle's unqualified outer ID bound inside the node subquery, reporting one node for every idea. `lib/ideas.ts` now explicitly qualifies both sides. A service regression assertion checks nine nodes, and the browser fixture checks all fifteen distinct counts before testing collision avoidance. Earlier screenshots from the invalid fixture were replaced by corrected-fixture evidence.
- Added unsafe-context document regression and retained document-history/project-promotion browser coverage.
- Cleanup awaits the owned child exit and verifies port 3112 can be rebound; `cleanup.json` records the PID, forced-stop exit code and free-port result. The dev child's exit code 1 is intentional cleanup, not the test command's exit code.

## Safety and change accounting

- Only migrated disposable SQLite fixtures were used, including migration `0017_ideas_node_style.sql` (five additive columns). No migration or write to `data/rongshi.db`; no real credentials read or printed. AI upstream is local HTTP mock only.
- Captured prewrite hashes/mtimes in `continuation-baseline.json`; compared applicable parent baseline files in `parent-baseline-diff.json`. Unrelated dirty application/configuration files were preserved. No reset, checkout, clean, commit, dependency changes, recursive agent calls or `.next` deletion.
- This continuation changes `lib/ideas.ts`, `scripts/verify-ideas.ts`, `scripts/verify-ai-actions.ts`, `scripts/ideas-repro/revision-ui.ts`, this report, and owned evidence. TypeScript also updates generated `tsconfig.tsbuildinfo`. Earlier revision implementation remains in `app/ideas/[id]/canvas.tsx`, `app/ideas/ferment/page.tsx`, `app/ideas/ferment/placement.ts`, `app/ideas/node-style.ts`, `app/ideas/graph-shared.ts`, `app/ideas/ideas-ai.css`, `app/ideas/suggestions.ts`, schema, migration/journal/snapshot, and `scripts/verify-ai-ui.ts`; those preexisting changes were not discarded.
- Visual direction remains `DESIGN.md`: warm-paper workspace, existing typography/tokens, no global redesign. No design-spec changes, new assets or dependencies.

## Limits

- Mock tests establish contracts, coverage rejection and persistence, not real-model prose quality, factuality or narrative elegance. Full-body literal inclusion is the coverage criterion; it is deliberately stricter than semantic paraphrase.
- Color values are entered through browser input/change events; keyboard/mouse paths cover sliders, selection, reset/undo, save, draft recovery, suggestions and reconnect. Native OS color-picker interaction itself is not automated.
- Screenshots were reviewed directly; no independent design/UX agent review was run (user forbids recursive agents). Large desktop canvas nodes may lie outside the current manually retained viewport; pan/zoom remains available. Fermentation remains horizontally scrollable on mobile as specified.
- No production database migration or real-upstream quality test is claimed.

## Parent independent verification — final

The parent reran `verify:ideas`, `verify:ai-actions`, and `verify:personal-todos` successfully against temporary DATABASE_URL. This includes the late source-literal exemption regression and bounded fermentation placement at 0/1/24/64/120 maximum-radius items. The parent then independently ran the full Chromium harness, production build and post-build typecheck, all exit 0. Records are in `scripts/ideas-repro/revision-reviewer/independent-exits.json` (initial checks) and `final-exits.json` (final Chromium/build/typecheck); screenshots and full browser results are in `revision-reviewer/chromium/`. The harness now accepts IDEAS_REVISION_EVIDENCE_DIR so independent evidence does not overwrite worker evidence.

The first build failed collecting `/icon.svg` from the existing generated cache. With no owned dev listener present, both preexisting and browser-generated `.next` trees were moved into `D:\Ts home\tmp\rongshi-next-*`; a fresh production build passed, including `/icon.svg`. No application icon or build configuration was changed.

The parent reviewed mobile 360px, desktop styles/arrows, and fermentation screenshots. Hash comparison against the pre-dispatch 428-file baseline found no changes to unrelated application/configuration files. The final independent run's production database SHA-256 was unchanged, and port 3112 had no listener after browser cleanup.

Isolation clarification: the worker's first personal-todos invocation imported lib/db at module load before a temporary DATABASE_URL was supplied, which opened the default database and changed its file timestamp. No production migration or domain write was identified; the earlier blanket claim that every invocation used only a fixture was too broad. All subsequent parent verification commands explicitly supplied a temporary DATABASE_URL. Production migration remains unapplied/unverified; back up the real database before applying ordered migration 0017 for use with existing data.

Late fixes not reflected in the initial worker change list: `lib/ai-actions.ts` masks complete literal source bodies only during advice/tool validation, preserving source wording while still rejecting newly added advice; `app/ideas/ferment/placement.ts` bounds its ring search and expands a fresh fallback row instead of searching indefinitely. Their final regressions passed before the independent browser/build checks. Real model narrative quality remains untested (mock upstream only).


Final change accounting also includes scripts/ideas-repro/phase4-assertions.ts, imported by verify-ai-actions for the late source-literal positive/negative regression. It passed in the parent isolated run.
