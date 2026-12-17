# bjir: known state

What earlier reviews found, fixed or accepted. Read it before the checks so nothing settled gets
raised again, and update it at the end of every review (facts that changed, new accepted items,
new sizes). Last updated: 2026-12-17.

## Performance

- `cached()` in `jira.js` serves the old value while it refreshes after its ttl; its keys are
  fixed (fields, myself, board, pinned and editmeta per project, collaborators, Completion
  Criteria options), so it doesn't grow.
- Editmeta (~230 KB) is kept once per project + issue type until the app closes, shared by
  all tabs. An answer with nothing editable isn't kept. Known limits: new versions or options
  show after a restart; a locked issue can look editable (Jira's error shows on save).
- Status transitions are fetched on hover and kept until the issue reloads. Since 12-09 every
  subtask row has its own status menu, so moving down the status column fetches each one.
- Subtask assignees: one extra search (`parent = KEY`, assignee only) per issue load when the
  issue has subtasks, including the reload after every action.
- Backlog people + criteria filter: JQL also returns all the picked people's subtasks in the
  section; those whose parent doesn't match are dropped locally (`criteriaSubtasks`).
- Tab back history is capped at 50 pages (`tabs.js`); closed tabs at 20.
- `jira://` assets: only 2xx answers get `Cache-Control: max-age=86400`.
- No polling or intervals; hidden tabs refresh only when shown again after a minute.
  Listeners are removed (FieldEditor, resize, and menus through `useDismiss` in `jira.js`);
  App's window listeners live for the app's life.
- The theme switch crossfades the window for 0.3 s (View Transitions, one snapshot).
- Search bar: an empty box fetches recent issues (`issueHistory()`, 8 rows) each time it gets
  focus; typing fetches after a 200 ms pause, newest request wins. Accepted, not cached.
- Create dialog: recent projects kept an hour, work types and create fields 10 minutes per
  project (+ type), in `cached()`.
- The issue load also asks for the three `aggregatetime*` fields (subtask totals).
- Tabs are saved to `localStorage` on every change (deep watch), including each step of a tab
  drag. Accepted: few writes, small object.
- Rich text editors (comment box, reply, description) each listen to `selectionchange` while
  mounted, so every open issue tab has at least one listener; each call returns early unless
  the selection is in that editor. Accepted.
- Clone fetches the original's every field once (`getIssueAll`, v3), only when Clone is clicked.
- History drawer: the whole changelog is fetched (100 a page) each time it opens; not cached.
  App's `history` map keeps one small entry per tab that ever opened History. Accepted.
- Search bar: the box keeps its full width and slides with a transform (no layout per frame);
  the dim layer fades over the whole window at the same time. Hard-coded toolbar offsets (80px,
  44px, 124px) are marked `ponytail:` in `style.css`.
- Sizes on 2026-12-17: JS 175 KB (62 KB gzip), CSS 26 KB (6.4 KB gzip), app 5.3 MB. Up from 172 /
  61 / 24.5 KB on 12-14: History drawer, search bar changes, rich editor in Create.
- Sizes on 2026-12-14: JS 172 KB (61 KB gzip), CSS 24.5 KB (6.0 KB gzip), app 5.3 MB. Up from
  154 / 55 / 22 KB on 12-11: rich text editor, ADF converter, title/description editing, clone.
  Sizes on 2026-12-11: JS 154 KB (55 KB gzip), CSS 22 KB (5.6 KB gzip), app 5.3 MB. Release
  profile already uses LTO, `opt-level = "s"`, strip, one codegen unit.
- Accepted: the sprint picker fetches sprints each time it opens; `/rest/api/3/field` is
  fetched once per launch (size not measured); every tab stays mounted while open (memory
  not measured).

## Security

What to keep checking:

- **Rust `jira` command:** `rest_url` checks the *parsed* URL (host is gdncomm, path starts with
  `/rest/`), because the parser turns encoded dots (`%2e%2e`) into `..`, and those got past a
  check on the raw text. Any new path check works the same way; extend the `rest_url` test in
  `main.rs` for new cases (`cargo test` needs `/opt/homebrew/opt/rustup/bin` on `PATH`).
- **Methods:** only GET, POST and PUT. A new DELETE or any new Tauri command is a finding to raise.
- **`open_external`:** only `http`, `https` and `mailto`.
- **`cleanHtml`:** removes `script, iframe, frame, object, embed, form, style, link, meta, base,
  map, area`, `on*` attributes and `javascript:` values, and drops any `href` that isn't
  http/https/mailto/`#` (same-site paths become full Jira links first). Every `v-html` must go
  through it. `map`/`area` since 2026-12-17: their links got past the app's `<a>` click handling.
- **Navigation:** the `stay-in-app` plugin in `main.rs` (`app_page`) lets the window show only
  `tauri://localhost` or the localhost dev server; anything else is blocked (tested).
- **`jira://` answers:** carry `X-Content-Type-Options: nosniff` and a `sandbox` CSP, so a
  Jira-hosted HTML file can't run as a page with the login. The path is parsed and its origin
  checked (`asset_url`, tested), like `rest_url`.
- **CSP:** `script-src 'self'`, and `connect-src` without `jira:`, so the page can't read
  `jira://` responses. Widening either is a finding.
- **Token:** stays in Rust (0600 file); the page only gets the email; errors carry no token.
- **Text from Jira shown as text:** Completion Criteria option labels come as HTML from the
  JQL suggestions endpoint; they're read with `DOMParser` (inert: no scripts, no loads) and
  shown as text, not `v-html`.
- **Create dialog:** POST `/rest/api/3/issue` (description from the rich text editor, as ADF;
  a clone then POSTs `/rest/api/2/issueLink`); the project key goes into createmeta paths through
  `encodeURIComponent`. No new method or command.
- **Rich text editor:** pasted HTML is parsed with `DOMParser` (inert) and cut down by
  `cleanPaste` (allowed tags, no attributes but an http/https/mailto `href`) before it's inserted.
  `load()` sets `innerHTML` only from `fromAdf`, which escapes all text and attributes. Typed
  links without a scheme get `https://`. Comments, replies and descriptions go to Jira as ADF
  (v3).
- **History:** GET `/rest/api/3/issue/{key}/changelog` (key through `encodeURIComponent`); values
  are shown as text, not HTML.
- **Reactions:** `/gateway/api/reactions` refuses the API-token login (401, tested 2026-12-11),
  so bjir has none, and `rest_url` still allows only `/rest/`. Don't widen it for reactions.
- **Keys and JQL:** issue keys reaching a request are checked (`KEY` regex,
  `issueKeyFromUrl`) or come from Jira; user text in JQL is escaped; paths use
  `encodeURIComponent`.
- **Accepted, not fixed:** a failed "clones" link after a clone is ignored (the copy exists
  and opens). Images in issue content may load from any `https` host (shows the
  IP address to that site); `jira://` assets load any gdncomm path with the login, since icons
  live outside `/rest/`.

## DRY

Shared helpers to reuse before writing new ones:

- `jira.js`: `cached()`, `useAutoRefresh` (load on mount, ⌘R and when a stale tab comes back),
  `useDismiss` (close a menu on outside mousedown or Esc), `statusClass`, `cleanHtml`.
- `adf.js` (pure, tested in `adf.test.js`): `toAdf`, `fromAdf`, `cleanPaste`, `esc`, `LINKABLE`
  (the http/https/mailto check for links).
- `fields.js` (pure, tested in `fields.test.js`): `historyRows`, `textareasAsAdf` (typed text in
  paragraph fields as ADF for the v3 create), `toOpt` (any Jira value as a picker option),
  `cloneFields`, `nextPart`, durations, dates (`localInput`, `jiraDateTime`,
  `startBefore`, `monthGrid`, `pad`, `shortDate` for "10 Dec 2026"), `createRows`, `ttPercent`, backlog filters (`backlogJql`, `criteriaPicked`,
  `criteriaSubtasks`), `nestSubtasks`, `rankPeople`.
- Components: `Drawer.vue` (slide-in panel over a dimmed page: backlog issue, History),
  `RichEditor.vue` (rich text box: comments, replies, description), `Icon.vue` (line icons), `StatusMenu.vue` (status lozenge + transitions),
  `DateTimePicker.vue` (date or date-time field), `Modal.vue` (dialog frame: backdrop, title,
  close, Esc, foot slot), `FieldEditor.vue` (any field's editor; also used by the Create
  dialog, its second `save` argument is what was picked).
- CSS: `.editor-btns` (Save/Cancel row under any editor), `.field-pair` (two labeled fields side by side in dialogs), `.tip` / `.tip-left` (name label on hover), `.menu` + `.menu-list` (+ `.menu-check`),
  `.lozenge`, `.skel*` (loading skeletons), `.dt-*` (picker).
- Merged on 2026-12-09: the menu dismiss code (backlog filters, status menu) into `useDismiss`;
  the status menu's own chevron into `Icon`; the subtask criteria filter into `criteriaSubtasks`.
- Merged on 2026-12-11: the two dialogs' frames into `Modal.vue`; the "10 Dec 2026" format into
  `shortDate`; the plus icon into `Icon`; `.tt-fields` renamed `.field-pair` since Create uses it
  too; the two checkbox styles into one rule.
- Merged on 2026-12-17: the backlog's issue drawer and the History drawer into `Drawer.vue`; the
  three copies of the dim color into one rule (`.drawer-backdrop, .modal-backdrop, .search-dim`);
  the duplicate `.search-bar input` rules; the Create dialog's text-field wrap into `textareasAsAdf`.
- Merged on 2026-12-14: the crumbs' copy-link SVG into `Icon` (`link`) and its own tooltip into
  `.tip`; `.edit-foot` into `.editor-btns`; the editor's link check into `LINKABLE`;
  `FieldEditor`'s option converter into `toOpt`.
- Left apart on purpose: `fullDate` (date and time) and the backlog's day-and-month label are
  different formats, not copies of `shortDate`.
