# bjir

*Bukan Jira*: "not a Jira" in Indonesian.

A small, fast Mac app for gdncomm Jira (`https://gdncomm.atlassian.net`). It doesn't load Jira's
web app: each tab is one API call, so many open issues cost very little. Built with Tauri 2: a
Rust core (login, Jira calls, images) and a small Vue UI in macOS's own WebView.

Other orgs' Jira keeps opening in Chrome.

## What it does

- **Tabs in the sidebar**: `⌘T` new tab, `⌘W` close, `⌘⇧T` reopen a closed tab, `⌘1`–`⌘8` jump
  to a tab, `⌘9` last tab, `⌃Tab` / `⌃⇧Tab` or `⌘⇧[` / `⌘⇧]` next/previous, `⌘[` back, `⌘R`
  reload. Drag tabs to reorder them (Backlog stays on top). Middle-click a tab to close it. Tabs
  come back on relaunch. Opening an issue that's already open switches to its tab.
- **Backlog**: the board's sprints and backlog, filtered by text, assignee (overlapping avatars,
  more behind `+N`) and Completion criteria. Issues open in a drawer over the list.
- **Search** (`⌘K`): recent issues when empty, matching issues while you type. It also takes an
  issue key (`ulp-123`), any Jira link, JQL (`project = ULP AND sprint in openSprints()`) or plain
  text for a full search. `⌘↩` opens the result in a new tab.
- **Issue view**: edit the title and description (each from its own Edit button), any sidebar
  field, status, assignee, subtask statuses and time tracking (with subtask totals). Copy link,
  Clone, History, open in Chrome.
- **Comments**: a rich text editor like Jira's (bold, lists, code, quotes, links); pasted
  formatted text keeps its formatting. Reply to a comment, copy a comment's link.
- **Create** (`⌘N`) and **Clone**: Jira's create fields with the same editors. A clone copies the
  original's fields and description, is titled "… - Part N", and is linked as "clones".
- **History**: an issue's changelog in its own drawer (nested over the backlog's drawer).
- **Links**: click an issue link to open it (in the drawer on the backlog), `⌘`-click or
  middle-click to open it in a background tab. Other links open in your default browser.
- Light and dark mode (follows macOS until you pick one in the toolbar).
- A tab you come back to after more than a minute refreshes itself quietly.
- Closing the window only hides it, so links open instantly. `⌘Q` quits.

## Setup

1. Build and install (needs Rust: `brew install rustup`, then `rustup default stable`):

   ```bash
   ./install.sh
   ```

   This puts `bjir.app` in `~/Applications`, registers the `bjir://` link, and links
   `~/.finicky.js` to `finicky/finicky.js` (unless you already have a Finicky config).

2. Open bjir and sign in with your Atlassian email and an
   [API token](https://id.atlassian.com/manage-profile/security/api-tokens). The token is kept in
   `~/Library/Application Support/local.bjir/credentials.json`, readable only by your user account.

3. **Links from other apps** (Teams, Slack, IntelliJ, Mail): open Finicky
   (`brew install --cask finicky` if it isn't installed) and let it become the default browser.
   It sends gdncomm issue links to bjir and everything else to Chrome. Hold `⌥` while
   clicking a link to open it in Chrome anyway.

4. **Links clicked inside Chrome**: these never reach the default browser, so a small extension
   catches them. Open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and
   pick the `chrome/` folder. The first time, Chrome asks to open bjir: tick "Always allow".
   The extension doesn't run on Jira's own pages, so Jira in Chrome still works as usual. Hold `⌥`
   to open a link in Chrome.

## Windows

1. Download `bjir_<version>_x64-setup.exe` from the repo's
   [Releases](https://github.com/gdncomm-muhammad-mukhbit/bjir/releases) and run it. The app isn't
   signed, so Windows SmartScreen says "Windows protected your PC": click **More info**, then
   **Run anyway**.
2. Sign in the same way as on a Mac. The token is kept in Windows Credential Manager.
3. Shortcuts use `Ctrl` where the Mac uses `⌘` (`Ctrl+K` search, `Ctrl+T` new tab…), and
   `Alt+←` goes back.

Differences from the Mac version:

- bjir draws its own minimize, maximize and close buttons at the end of the toolbar; drag the
  empty part of the toolbar to move the window.
- Closing the window quits the app (there's no Dock to bring a hidden window back).
- Links from other apps (Teams, Slack, Mail) aren't sent to bjir. The Chrome extension works the
  same as on a Mac.

**Releasing a new Windows build:** bump `version` in `src-tauri/tauri.conf.json`, commit, then
push a matching tag (`git tag v0.2.0 && git push origin v0.2.0`). GitHub Actions
(`.github/workflows/windows.yml`) builds the installer and attaches it to a Release for that tag.

## Layout

```
src-tauri/src/main.rs   Rust core: login, Jira API calls, jira:// image proxy, menu, deep link
src/                    Vue UI
  App.vue               Sidebar and tabs, toolbar, shortcuts, link routing, drawers
  tabs.js               Tab state (saved to localStorage)
  jira.js               Jira API calls and shared helpers
  fields.js             Pure helpers: fields, dates, filters, clone, history (tested)
  adf.js                Rich text <-> Jira's document format (tested)
  links.js              Issue link and search input parsing (tested)
  components/           BacklogView, IssueView, SearchView, SearchBar, RichEditor,
                        CreateIssueModal, HistoryView, FieldEditor and smaller parts
finicky/finicky.js      Finicky rule
chrome/                 Chrome extension
```

The issue-link pattern lives in three places (`src/links.js`, `finicky/finicky.js`,
`chrome/content.js`). Change all three together.

## Making changes

| You changed | Then |
|---|---|
| Anything in `src/` or `src-tauri/` | `./install.sh`, then reopen the app |
| `finicky/finicky.js` | Nothing: Finicky reloads it |
| `chrome/` | Reload the extension in `chrome://extensions` |

Run the tests:

```bash
npm test
```

Dev mode with hot reload: `npx tauri dev`. Deep links only work in the installed app.

## Known limits

- Built for gdncomm's Jira: the site, the ULP board (448) and some custom field IDs are written
  into the code.
- Descriptions with images, panels, colors or other rich content can't be edited in bjir (the
  Edit button says so). No @-mentions while typing, except the one a reply starts with.
- No reactions on comments: Jira doesn't accept them with an API token.
- No attachment uploads.
- Transitions that need extra fields on a screen fail with Jira's error. Use "Open in browser".
- No live updates. Use `⌘R`, or come back to a tab after a minute.
- Links typed into Chrome's address bar aren't caught, only clicked ones.
- The token sits in a plain file (mode 0600), not the Keychain: any program running as you can read it.
