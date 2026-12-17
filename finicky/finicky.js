// Finicky config: gdncomm Jira issue links open in bjir, everything else in Chrome.
// Hold ⌥ (Option) while clicking a link to send it to Chrome anyway.
// Keep ISSUE in step with chrome/content.js and src/links.js.
const ISSUE =
  /^https:\/\/gdncomm\.atlassian\.net\/(browse\/[A-Z][A-Z0-9_]+-\d+|jira\/.*([?&]selectedIssue=|\/issues\/)[A-Z][A-Z0-9_]+-\d+)/

export default {
  defaultBrowser: 'Google Chrome',
  rewrite: [
    {
      match: (url) => ISSUE.test(url.href) && !finicky.getModifierKeys().option,
      url: (url) => new URL('bjir://open?url=' + encodeURIComponent(url.href)),
    },
  ],
  handlers: [
    {
      match: (url) => url.protocol === 'bjir:',
      browser: { name: 'local.bjir', appType: 'bundleId' },
    },
  ],
}
