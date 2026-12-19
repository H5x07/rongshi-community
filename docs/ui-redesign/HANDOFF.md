# Handoff: "workshop notebook" visual redesign of rongshi-community

Written 2026-11-01, about 17:40 Asia/Shanghai. Work was stopped by the user partway through. No `.tsx` or `.css` file has been touched since the stop.

## 1. Status

| Item | State |
| --- | --- |
| New theme file `app/notebook.css` | Written and imported |
| Markup changes (see section 4) | Written |
| `npm run typecheck` | Passed, but it was run before the last two CSS edits. Those edits were CSS only, so typecheck is not affected |
| Desktop screenshot check, home `/` and project detail `/projects/4` | Done (round `r1`). Found two defects, fixed in CSS, fix not yet viewed |
| Screenshot check of all other pages and all mobile layouts | **Not done.** The run was interrupted and the `r2` folder is empty |
| Verify scripts (`verify:*`) | **Not run** |
| Independent visual or UX review | **Not done** |
| `DESIGN.md` update | **Not done.** It still describes the old dark-sidebar teal/amber design (section 8) |

The dev server on port 3000 (PID 11440, started by the user, not by this session) hot-reloads. It is serving the current, partly verified state.

## 2. Direction and how it was chosen

- The user asked for a "full visual redesign". I proposed three directions in text: A Ledger, B Workshop notebook, C Karst strata. I recommended B.
- The reply was "Decision from the product owner. Proceed now." It **did not name a direction**. I assumed B plus the scope I had listed. **The direction has not been explicitly confirmed by the user.**
- Scope I assumed: every page. Keep the name "我爱溶蚀战队", the Chinese copy and the Lucide icons. Small layout changes are allowed. No business logic, server actions or data changes.

**What B means in practice**
- **Palette:** a warm paper canvas (`--paper #f4f0e7`), white sheets only for forms and repeated objects, and ink (`--ink #1f1b16`) for text and primary buttons.
- **Seal red:** vermilion (`--seal #b8432f`) is used only for the current position and things that need attention. That covers the active nav icon, the active tab underline, status stamps, the date line on home, unread dots and the brand seal.
- **Status colours:** leaf green means completed, ochre means pending or recruiting and is also used for permission notes, and slate marks informational tags.
- **Section headings:** serif titles over a 1.5px ink rule, like a notebook page. There are no stacked cards and no shadows except on popovers.
- **Fonts:** `--font-serif` (Noto Serif SC, Source Han Serif SC, Songti SC, STSong) for page, section and object titles, and `--font-sans` (Noto Sans SC, PingFang SC, Microsoft YaHei) for everything else. No web fonts are loaded. Font loading from Google was avoided because the remote server may not be able to reach it. Machines without a CJK serif fall back to sans.
- **Shapes:** radius 4px for controls and 6px for sheets.
- **Motion:** `--dur-quick` 160ms for feedback and `--dur-move` 220ms for movement. Page content fades and rises 6px on entry with a stagger, popovers open with a pop, arrows nudge on hover. All animation is turned off under `prefers-reduced-motion`.

## 3. CSS structure after the change

- `app/globals.css` and `app/builder.css` hold layout and structure. All hardcoded colours in them were replaced with theme tokens. A remap script converted ~200 distinct hex values; 0 remain.
- `app/notebook.css` (≈41 KB) is the only theme layer. It is imported last in `app/layout.tsx`. It defines the tokens, plus aliases for the legacy names `--moss`, `--rust`, `--soft-green`, `--soft-orange`, `--panel` and `--surface`.
- Other edits to the two layout files:
  - Removed the old ":root" token line and the whole "2026 workspace redesign" override block (old lines 115–302, including the `WORKSHOP / 01` decoration on the login page).
  - Changed `'DM Mono', monospace` to `var(--font-sans)` everywhere. The DM Mono font was never actually loaded.
  - Made small text one size larger: 9, 10 and 11px became 12px, and 12px became 13px.
  - Removed `.brand span` / `.brand strong`, the `.project-detail-page --muted` override, the `.project-detail-page :is(.badge…)` colour override, and the `!important` rule `.source-selected` in `builder.css`.
  - Focus outlines in the base CSS now use `var(--focus-ring)`.
- **Bug introduced and already fixed:** the remap regex had collapsed `.project-detail-page :is(` into `.project-detail-page:is(` in 4 places. All 4 were restored, which I checked against the backup. No other selector had a space before a colon.

## 4. Markup changes, by file

| File | Change |
| --- | --- |
| `app/components/workspace.tsx` | Rewritten shell and home page; application logic unchanged. The sidebar brand is now a `BrandSeal` (exported) plus the name. The user name and role moved from the top bar to the sidebar footer. The breadcrumb now shows only the section name, and only on mobile. Home is now a two-column grid: "当前工作区" and "分配给我的任务" as row lists on the left; the todo list and "未来排期" in a sticky right column. Each project row is a full link. |
| `app/components/personal-todo-list.tsx` | Container class changed from `panel` to `side-block`. Added an unfinished-item count. |
| `app/auth-form.tsx` | "PRIVATE WORKSHOP" replaced by the 溶 seal plus "我爱溶蚀战队". |
| `app/forum/page.tsx` | Removed the English label. Added a topic count. The empty state now appears above the compose form instead of below it. |
| `app/components/content-forms.tsx` | Removed "NEW DISCUSSION" and the plus icon from the post form heading. |
| `app/community/page.tsx` | Removed the intro block (see the removed copy below). Removed the English labels; "MODERATION" became "管理员处理". |
| `app/notifications/page.tsx` | Removed "INBOX". |
| `app/projects/page.tsx` | Removed "COMMUNITY PROJECTS" and "YOUR WORK". The count moved into the heading. |
| `app/projects/new/builder.tsx` | Removed "WORKFLOW BUILDER", "PROJECT SETUP" and "04 · PREVIEW". "01–03 · …" became "步骤 1–3". |
| `app/admin/page.tsx` | The header now has the class `admin-header`, with the back link placed above the h1. Before this, the admin page had no layout CSS at all. |
| `app/layout.tsx` | Added `import "./notebook.css"`. |

**Elements removed from the UI.** The user should confirm these:
- "工作区设置" in the sidebar. It was a non-clickable item with no route behind it.
- The "实时数据 · date" chip in the page heading. On home it is replaced by a formatted date such as "11月1日星期日".
- The ticking full timestamp that used to sit above the home greeting.
- The community intro block: "把使用过程中的想法交给社区 / 建议与支持数会保存在数据库，并在成员间共享。"
- All decorative English uppercase labels.

No verify script references any of the removed text or classes (checked with grep on `scripts/`).

## 5. Open defects and unverified items

1. The `r1` round found two defects, and both CSS fixes were applied but **not yet viewed in a browser**:
   - The brand seal showed as an empty red square. The fix removed `.brand span` from `globals.css`.
   - The mobile menu button showed on desktop. The fix adds `.icon-button.mobile-menu { display:none }`, overriding `builder.css`'s `.icon-button { display:grid }`, and shows it again under 680px.
2. Logout on mobile: the old CSS hid `.login-button` under 680px, and `notebook.css` shows it again (`display:inline-flex`). The notification button uses the same class, so check that both fit in a 390px top bar next to "发起项目".
3. Never viewed after the change:
   - `/projects`, `/projects/past`
   - `/projects/4?view=workflow`, `/projects/4/workflow`
   - `/projects/new`, `/forum`, `/forum/[id]`, `/community`
   - `/notifications`, `/admin`, `/login`, `/register`
   - every mobile layout
4. The real data is thin: 1 user, 1 project, 0 tasks, 0 forum posts, 0 community entries. Long content, populated forum and community lists, and runtime states (votes, tasks, proposals) have not been seen in the new style.
5. Heading fonts: only machines with a CJK serif installed show the serif. This dev machine has `NotoSerifSC-VF.ttf`. Check how the headings look on a machine without one.
6. The selector `.ledger-row > .ledger-main:first-child:nth-last-child(2)` makes task rows without a status stamp span both columns. It has not been seen with real task data.

## 6. Temporary state left in place on purpose (per user instruction)

| Thing | Where | Notes |
| --- | --- | --- |
| Preview login session | `data/rongshi.db` → `sessions.id = 30`, user_id 1 (`h5x`) | Created 2026-11-01 17:14:23. **Expires on its own at 19:14:23.** The raw token is in `tmp/preview-token.txt`. To remove it early, run `node tmp/preview-session.cjs delete`, which also deletes the token file. |
| Screenshot helper | `tmp/snap.mjs` | Takes screenshots through Edge headless and the Chrome DevTools Protocol, with the session cookie injected. Usage: `node tmp/snap.mjs <outDir> <WxH> <path>[!] …` (a trailing `!` takes a full-page shot). Needs the preview token. |
| Colour-remap script | `tmp/map-tokens.mjs` | Already applied. **Do not run `--apply` again.** It is not idempotent: font sizes would go up a second time. |
| Session helper | `tmp/preview-session.cjs` | `create` / `delete` |
| Screenshots | `.oil-ui/notebook-redesign/baseline/` (before), `r1/` (home and detail after the first pass), `r2/` (empty) | |
| Pre-existing, not mine | `tmp/db-peek.cjs`, `docs/ui-redesign-run.log` | Created earlier on 2026-11-01 by whoever dispatched this session |

No leftover headless Edge processes were found (checked for profiles matching `rs-snap-*`).

## 7. Rollback

The backup was taken before any edit: `D:\Ts-archive\backups\rongshi-app-before-notebook-20261101\` contains the full `app\` folder (39 files) and `DESIGN.md`.

To roll back:
1. Copy `D:\Ts-archive\backups\rongshi-app-before-notebook-20261101\app\*` back over `rongshi-community\app\`.
2. Delete `app\notebook.css`. It doesn't exist in the backup, so copying alone leaves it behind, but once the backup's `layout.tsx` is restored nothing imports it.

The project is not a git repo, so this backup is the only diff source.

## 8. Suggested next steps, in order

1. Confirm with the user that direction B is the one they want. Get it explicitly, since it was assumed.
2. Run `node tmp/snap.mjs .oil-ui/notebook-redesign/r2 1440x900 "/!" "/projects!" …` and the same paths at `390x844`, then look at every image. Create a fresh preview session first if the current one has expired.
3. Fix whatever the screenshots show, in `notebook.css` first.
4. Run `npm run typecheck`, then the verify scripts listed in `README.md`. Per project practice, `verify:http` needs a build. Ask before running `npm run build`.
5. Update `DESIGN.md`:
   - Direction: the notebook.
   - Semantic roles: replace "深色侧栏" with the paper sidebar, "琥珀色" with seal plus ochre, and "蓝绿色" with leaf.
   - Fonts: serif for headings.
   - Sample pages: unchanged.
   - Mark each item "Agent 推断" until the user confirms.
6. Delete the preview session (`node tmp/preview-session.cjs delete`) and the `tmp/` helpers when the work is finished.
