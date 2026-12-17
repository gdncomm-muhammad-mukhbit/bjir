// Links clicked inside Chrome never reach the default browser (Finicky), so catch gdncomm Jira
// issue links here and hand them to the app. Not run on Jira's own pages, so Jira in Chrome
// still works as usual. Keep ISSUE in step with finicky/finicky.js and src/links.js.
const ISSUE =
  /^https:\/\/gdncomm\.atlassian\.net\/(browse\/[A-Z][A-Z0-9_]+-\d+|jira\/.*([?&]selectedIssue=|\/issues\/)[A-Z][A-Z0-9_]+-\d+)/

function onClick(e) {
  if (e.altKey || (e.type === 'click' && e.button !== 0) || (e.type === 'auxclick' && e.button !== 1)) {
    return
  }
  const a = e.target.closest?.('a[href]')
  if (!a || !ISSUE.test(a.href)) return
  e.preventDefault()
  e.stopImmediatePropagation()
  window.top.location.href = 'bjir://open?url=' + encodeURIComponent(a.href)
}

window.addEventListener('click', onClick, true)
window.addEventListener('auxclick', onClick, true)
