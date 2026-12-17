---
name: daily-review
description: >-
  The daily review of bjir (the personal Tauri + Vue Jira client in ~/claude-apps/bjir): goes
  over every file changed since the last review and runs the same seven checks each time
  (performance, security, DRY, code quality, reliability, tests, design consistency), fixes what's
  clearly wrong, asks about taste calls and reports every check by name. Use when the user asks
  for "the daily review", "daily review", "review today's changes" or "run the review" in bjir.
  Only for bjir: it stops with an error in any other folder.
---

# bjir daily review

The same review every time, for `~/claude-apps/bjir` only. For bjir it replaces the generic
review flow (`review-context.md`, `fe-review`).

Paths below are relative to this skill's folder, `~/claude-apps/bjir/.claude/skills/daily-review`.

## Step 0: Make sure this is bjir

Run from the session's working directory (don't `cd` first):

```bash
sh ~/claude-apps/bjir/.claude/skills/daily-review/scripts/review.sh check
```

If it exits with an error, **stop**. Tell the user the review only runs inside the bjir project,
quote the script's message, and do nothing else: no reading, no checks, no fixes. Don't work
around it by changing folders unless the user says so.

## Step 1: Find what changed

```bash
sh ~/claude-apps/bjir/.claude/skills/daily-review/scripts/review.sh changed
```

It prints the last review's time and every project file changed since. bjir isn't a git repo, so
there's no diff: read each changed file in full, and use the conversation (if this session made
the changes) to tell which parts are new. Review only the new parts, plus anything they touch.

Then read `references/known-state.md`. It holds what earlier reviews fixed or accepted; don't
raise those again unless something about them changed.

## Step 2: Run every check

Run all seven, every time, on the changed parts.

1. **Performance:** optimization as a whole, not only speed.
   - **Speed:** startup time, time to first content, requests that wait on each other, anything
     that makes the app feel slow.
   - **Network:** requests per screen, payload size (only the fields needed), repeated fetches
     that a cache could serve.
   - **CPU and rendering:** work repeated on every render, computeds and watchers that do too
     much, large lists, layout or style work on every frame (drag, scroll), costly CSS effects.
   - **Memory:** caches that only grow, data kept for hidden tabs, listeners, timers and
     observers that aren't removed.
   - **Idle work:** timers, polling or animations running when nothing is on screen (battery).
   - **Size:** JS and CSS bundle (`npx vite build`), the app bundle (`./install.sh` prints it),
     new dependencies. Compare with the sizes in the known state.
   - **Storage:** how often and how much is written to `localStorage` or disk.
2. **Security:** what the page can make the Rust core do, token handling, HTML from Jira, paths
   and URLs. Go through every "What to keep checking" item in the known state. A new Tauri
   command, a new HTTP method, a wider CSP or a `v-html` without `cleanHtml` is always a finding.
3. **DRY (don't repeat yourself):** the same knowledge written in more than one place.
   - Logic: two functions doing the same job, copied handlers (outside click, Esc, drag), the
     same calculation in two components, constants or regexes copied between files.
   - Markup: template blocks repeated with small changes that could be one component or a
     `v-for`.
   - Styles: CSS rules repeating the same declarations, colors or sizes typed as literals where a
     variable exists.
   - Before writing a new helper, check the shared ones listed under "DRY" in the known state.
   - Only merge things that change for the same reason. Two pieces that merely look alike today
     stay apart; say so in the report.
   - New pure helpers go in `src/fields.js` (no app imports) so they can be tested.
4. **Code quality:** dead code, leftovers from replaced features, unused imports and CSS rules,
   formatting that differs from the file around it.
5. **Reliability:** races between requests, errors that leave the screen stuck or say nothing,
   timeouts, state that goes stale after a reload.
6. **Tests:** pure logic added since the last review gets a test in `src/*.test.js`.
7. **Design consistency:** the same kind of thing styled differently (buttons, inputs, icons,
   radii, spacing, date formats, indents), colors that break in dark or light mode, interactions
   that behave differently from their siblings (one menu closes on outside click, another
   doesn't).

## Step 3: Fix, or ask

- Fix what's clearly wrong, and changes that make one thing match its siblings or work in both
  themes.
- Visible changes that pick between two looks, or remove a control, go to the user as a
  question. Ask one at a time, and don't apply them before the answer.
- Don't start a dev server to look at visuals (`no-dev-server-unless-asked.md`). Say what wasn't
  looked at.

## Step 4: Verify

From `~/claude-apps/bjir`:

```bash
npm test
```

```bash
npx vite build
```

If Rust changed: `cd src-tauri && PATH="/opt/homebrew/opt/rustup/bin:$PATH" cargo test`.
If anything was fixed: `./install.sh` (builds, installs to `~/Applications/bjir.app`, reopens it).

## Step 5: Record the review

1. Update `references/known-state.md`: new facts, newly accepted items, new sizes, new shared
   helpers, and the "Last updated" date.
2. Mark the review done, so the next one starts from here:

```bash
sh ~/claude-apps/bjir/.claude/skills/daily-review/scripts/review.sh done
```

## Step 6: Report

- Name every check, 1 to 7, including the ones with nothing to fix, so a skipped check is
  visible.
- For each: what was found, what was fixed, what was left and why.
- List the questions for the user, and what couldn't be checked (visuals, anything not run).
- Test results and sizes, with the change from the last review.

## Why it's a skill

- 2026-12-06: the daily review started with speed, security and code quality.
- 2026-12-08: design consistency was added. That day's report covered only design and code
  quality; the user had to ask about speed, then security, which found the `%2e%2e` path hole.
- 2026-12-09: performance became optimization as a whole; the security results were written
  down as known state.
- 2026-12-10: the DRY check was added, and the review moved from a global rule to this skill so
  every run follows the same steps, and so it can't run outside bjir.
