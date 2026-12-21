import { jqlString } from './fields.js'

export const BASE = 'https://gdncomm.atlassian.net'

// Windows: Ctrl stands in for ⌘, and the app's jira:// scheme is served as http://jira.localhost.
export const isWin = typeof navigator !== 'undefined' && /Windows/.test(navigator.userAgent)
export const mod = (e) => (isWin ? e.ctrlKey : e.metaKey)
// A shortcut label written the Mac way ('⌘K', '⌘↩'), as it reads on this computer.
export const keyLabel = (s, win = isWin) => (win ? s.replace(/⌘/g, 'Ctrl+').replace(/↩/g, 'Enter') : s)
const ASSET = isWin ? 'http://jira.localhost' : 'jira://localhost'
export const DEFAULT_JQL = 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC'

const KEY = /^[A-Z][A-Z0-9_]+-\d+$/
const KEY_IN_PATH = /\/(?:browse|issues)\/([A-Z][A-Z0-9_]+-\d+)(?:[/?#]|$)/

// Issue key from a gdncomm Jira URL (browse link, board/backlog ?selectedIssue=, or the
// bjir://open?url=... deep link). null for anything else.
export function issueKeyFromUrl(raw) {
  let s = String(raw || '')
  if (s.startsWith('bjir:')) {
    try {
      s = new URL(s).searchParams.get('url') || ''
    } catch {
      return null
    }
  }
  let u
  try {
    u = new URL(s)
  } catch {
    return null
  }
  if (u.origin !== BASE) return null
  const selected = u.searchParams.get('selectedIssue')
  if (selected && KEY.test(selected)) return selected
  const m = u.pathname.match(KEY_IN_PATH)
  return m ? m[1] : null
}

// What the address bar opens: "backlog", an issue key or URL, a JQL query, or plain text search.
export function parseInput(text) {
  const t = text.trim()
  if (!t) return null
  if (t.toLowerCase() === 'backlog') return { view: 'backlog' }
  if (KEY.test(t.toUpperCase())) return { view: 'issue', key: t.toUpperCase() }
  const key = issueKeyFromUrl(t)
  if (key) return { view: 'issue', key }
  if (/[=~<>]|\b(in|not in|is|is not|was)\s*[(\w]|\border by\b/i.test(t)) {
    return { view: 'search', jql: t }
  }
  // text: what was typed, for the search bar to tell a plain text search from JQL.
  return { view: 'search', jql: `text ~ ${jqlString(t)} ORDER BY updated DESC`, text: t }
}

export const issueUrl = (key) => `${BASE}/browse/${key}`

// Jira content that needs the login (attachments, issue type icons) goes through the
// app's jira:// scheme, which adds the token in Rust.
export function assetUrl(src) {
  if (!src) return src
  if (src.startsWith(BASE + '/')) return ASSET + src.slice(BASE.length)
  if (src.startsWith('/') && !src.startsWith('//')) return ASSET + src
  return src
}
