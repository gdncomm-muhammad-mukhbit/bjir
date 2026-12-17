# bjir

*Bukan Jira*: "not a Jira" in Indonesian.

A small, fast Mac app for gdncomm Jira (`https://gdncomm.atlassian.net`). It doesn't load Jira's
web app: each tab is one API call, so many open issues cost very little. Built with Tauri 2: a
Rust core (login, Jira calls, images) and a small Vue UI in macOS's own WebView.

Other orgs' Jira keeps opening in Chrome.

## What it does

- **Tabs like Chrome**: `⌘T` new tab, `⌘W` close, `⌘⇧T` reopen closed tab, `⌘1`–`⌘8` jump to a
  tab, `⌘9` last tab, `⌃Tab` / `⌃⇧Tab` or `⌘⇧[` / `⌘⇧]` next/previous, `⌘[` / `⌘]` back/forward,
  `⌘R` reload, `⌘L` address bar. Middle-click a tab to close it. Tabs come back on relaunch.
- **Links**: click an issue link to open it in the current tab, `⌘`-click or middle-click to open
  it in a background tab. Non-issue links open in your default browser.
- **Address bar**: type an issue key (`ulp-123`), paste any Jira link, write JQL
  (`project = ULP AND sprint in openSprints()`), or plain text for a text search. `⌘↩` opens the
  result in a new tab.
- **Issue view**: status, assignee, reporter, priority, sprint, labels, fix versions, components,
  description, attachments, subtasks, linked issues and comments. Change status, assign to me,
  comment (Jira wiki markup), copy link, open in Chrome.
- **Home** (new tab): your open issues.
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

## Layout

```
src-tauri/src/main.rs   Rust core: login, Jira API calls, jira:// image proxy, menu, deep link
src/                    Vue UI
  App.vue               Tab bar, address bar, shortcuts, link routing, deep links
  tabs.js               Tab state (saved to localStorage)
  jira.js               Jira API calls and helpers
  links.js              Issue link parsing, address bar parsing (tested)
  components/           IssueView, SearchView, LoginView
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

- Descriptions are read-only. Comments are plain Jira wiki markup, without mentions.
- No boards, issue creation or field editing yet.
- Transitions that need extra fields on a screen fail with Jira's error. Use "Open in browser".
- No live updates. Use `⌘R`, or come back to a tab after a minute.
- Links typed into Chrome's address bar aren't caught, only clicked ones.
- The token sits in a plain file (mode 0600), not the Keychain: any program running as you can read it.
