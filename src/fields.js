// Field helpers with no app imports, so node --test can run them.

// Which inline editor a sidebar field gets, from Jira's edit metadata. null means read-only.
export function editKind(id, meta) {
  if (!meta) return null
  if (id === 'timeoriginalestimate') return 'estimate' // edited through timetracking
  const s = meta.schema
  if (s.custom?.endsWith(':gh-sprint')) return 'sprint'
  if (s.type === 'timetracking') return 'time'
  if (s.type === 'user') return 'user'
  if (s.type === 'array' && s.items === 'user') return 'users'
  if (meta.allowedValues) return s.type === 'array' ? 'picks' : 'pick'
  if (s.type === 'array' && s.items === 'string') return 'strings'
  if (s.type === 'issuelink') return 'parent'
  return { number: 'number', date: 'date', datetime: 'datetime', string: 'string' }[s.type] || null
}

// The rows Jira's create dialog asks for, in Jira's order: required fields Jira can't fill in
// itself, plus the usual extras. Summary and description have their own boxes. kind null: no
// editor here, set it after creating.
const CREATE_OWN = ['project', 'issuetype', 'summary', 'description', 'reporter']
const CREATE_EXTRAS = ['assignee', 'parent', 'labels', 'priority']
export const createRows = (fields) => fields
  .filter((f) => !CREATE_OWN.includes(f.fieldId) && ((f.required && !f.hasDefaultValue)
    || CREATE_EXTRAS.includes(f.fieldId) || f.schema?.custom?.endsWith(':gh-sprint')))
  .map((f) => {
    const kind = editKind(f.fieldId, f)
    return { id: f.fieldId, name: f.name, meta: f, kind: kind === 'time' ? null : kind }
  })

// A Jira value (person, option, sprint, work type…) as a picker option.
export const toOpt = (x) => ({
  id: String(x.accountId ?? x.id),
  label: x.displayName ?? x.name ?? x.value ?? x.key,
  icon: x.avatarUrls?.['24x24'] ?? x.iconUrl,
})

// Text typed into a rich text field (a paragraph field) as Jira's document format, which the
// create call wants; other values stay as they are.
export const textareasAsAdf = (meta, fields) => Object.fromEntries(Object.entries(fields).map(([id, v]) => {
  const f = meta.find((m) => m.fieldId === id)
  return [id, typeof v === 'string' && f?.schema?.custom?.endsWith(':textarea')
    ? { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: v }] }] }
    : v]
}))

// Jira's changelog as History rows, newest first: who, when, and each field's old → new text.
// An item's own "toString" key shadows the object method, so it's read only when it's really there.
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : null)
export const historyRows = (entries) => entries
  .map((e) => ({
    id: e.id, author: e.author, created: e.created,
    items: e.items.map((i) => ({
      field: i.field.charAt(0).toUpperCase() + i.field.slice(1),
      from: own(i, 'fromString') ?? own(i, 'from') ?? '',
      to: own(i, 'toString') ?? own(i, 'to') ?? '',
    })),
  }))
  .sort((a, b) => new Date(b.created) - new Date(a.created))

// A clone's title: "Title - Part 2", or the next part when the title already ends in "- Part N".
export function nextPart(title) {
  const m = title.match(/\s*-\s*Part\s+(\d+)\s*$/i)
  return m ? `${title.slice(0, m.index)} - Part ${Number(m[1]) + 1}` : `${title.trim()} - Part 2`
}

// What a clone copies: every field on the create screen the original has a value in, in the shape
// Jira's create call takes (values), plus what to show for it (picked, as the field editor gives).
// Rich text stays Atlassian Document Format, so the clone is made with the v3 API.
const CLONE_SKIP = [...CREATE_OWN, 'attachment', 'issuelinks', 'timetracking']
const asRef = (x) => (x.accountId ? { accountId: x.accountId }
  : x.type === 'doc' ? x
    : x.child ? { id: x.id, child: { id: x.child.id } }
      : x.id ? { id: x.id } : x)
export function cloneFields(meta, src) {
  const values = {}
  const picked = {}
  for (const f of meta) {
    const id = f.fieldId
    let v = src[id]
    if (CLONE_SKIP.includes(id) || v == null || v === '' || (Array.isArray(v) && !v.length)) continue
    if (editKind(id, f) === 'sprint') {
      // Jira only takes an open sprint.
      v = v.find((s) => s.state !== 'closed')
      if (!v) continue
      values[id] = v.id
      picked[id] = [toOpt(v)]
    } else if (id === 'parent') {
      values[id] = { key: v.key }
      picked[id] = v.key
    } else if (typeof v !== 'object') {
      values[id] = v
      picked[id] = String(v)
    } else if (v.type === 'doc') {
      values[id] = v
      picked[id] = 'Copied'
    } else if (Array.isArray(v) && typeof v[0] !== 'object') {
      values[id] = v
      picked[id] = v.join(', ')
    } else {
      values[id] = Array.isArray(v) ? v.map(asRef) : asRef(v)
      picked[id] = [].concat(v).map(toOpt)
    }
  }
  return { values, picked }
}

export const pad = (n) => String(n).padStart(2, '0')
// How the app writes a day: 10 Dec 2026.
export const shortDate = (d) =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// Text as a quoted JQL string: "say \"hi\"".
export const jqlString = (s) => `"${s.replace(/["\\]/g, '\\$&')}"`

// "2026-12-06T10:00" from a datetime-local input → "2026-12-06T10:00:00.000+0700", as Jira wants.
export function jiraDateTime(local) {
  const off = -new Date(local).getTimezoneOffset()
  const a = Math.abs(off)
  return `${local}:00.000${off < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}${pad(a % 60)}`
}

// Jira's ISO date-time → the local "YYYY-MM-DDTHH:mm" a datetime-local input takes.
export function localInput(iso) {
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// How full the time tracking bar is, in percent. Like Jira, the original estimate is the
// smallest the whole bar can stand for, so closing an issue (which zeroes the remaining time)
// keeps 2h of a 4h estimate at half.
export function ttPercent(spent, remaining, original) {
  const total = Math.max(original || 0, spent + remaining)
  return total ? (spent / total) * 100 : 0
}

// When logged work started if it ended now: `sec` seconds before `now`, as localInput text.
export const startBefore = (now, sec) => localInput(new Date(now - sec * 1000))

// The 42 days (6 weeks, Monday first) a month's calendar shows: { y, m, d, out } with m 0-based
// and out set for days of the months before and after.
export function monthGrid(y, m) {
  const first = new Date(y, m, 1)
  const start = new Date(y, m, 1 - ((first.getDay() + 6) % 7))
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    return { y: d.getFullYear(), m: d.getMonth(), d: d.getDate(), out: d.getMonth() !== m }
  })
}

// Comments as threads: replies (parentId) under the comment they answer, oldest first; threads
// newest first, like Jira. A reply whose parent isn't in the list shows as a thread of its own.
export function threadComments(comments) {
  const all = comments.map((c) => ({ ...c, replies: [] }))
  const byId = new Map(all.map((c) => [String(c.id), c]))
  const top = []
  for (const c of all) {
    const parent = c.parentId != null && byId.get(String(c.parentId))
    if (parent && parent !== c) parent.replies.push(c)
    else top.push(c)
  }
  return top.reverse()
}

// People on the given issues (assignee, reporter, Dev PIC, QA PIC), most shared issues first.
export function rankPeople(issues) {
  const counts = new Map()
  for (const { fields: f } of issues) {
    const people = [f.assignee, f.reporter, f.customfield_11438, ...(f.customfield_10116 || [])]
    for (const u of new Map(people.filter(Boolean).map((p) => [p.accountId, p])).values()) {
      const e = counts.get(u.accountId) || { user: u, n: 0 }
      e.n++
      counts.set(u.accountId, e)
    }
  }
  return [...counts.values()].sort((a, b) => b.n - a.n).map((e) => e.user)
}

// JQL for the backlog filters. Without an assignee filter subtasks are left out, as on Jira's
// backlog. `criteria` holds picked option values; null stands for "None" (field empty).
// With both filters, all of the people's subtasks come too: the criteria live on the parent, so
// getSectionIssues keeps only those whose parent matches (criteriaPicked).
export function backlogJql(assignees, field, criteria = []) {
  const q = jqlString
  const clauses = [assignees.length
    ? `assignee in (${assignees.map(q).join(',')})`
    : 'issuetype not in subTaskIssueTypes()']
  if (field && criteria.length) {
    const cf = `cf[${field.replace('customfield_', '')}]`
    const values = criteria.filter((c) => c !== null)
    const any = []
    if (values.length) any.push(`${cf} in (${values.map(q).join(',')})`)
    if (criteria.includes(null)) any.push(`${cf} is EMPTY`)
    if (assignees.length) any.push('issuetype in subTaskIssueTypes()')
    clauses.push(`(${any.join(' OR ')})`)
  }
  return clauses.join(' AND ')
}

// Whether an issue's Completion Criteria is one of the picked values (null: field empty).
export const criteriaPicked = (issue, field, criteria) =>
  criteria.includes(issue.fields[field]?.value ?? null)

// With people and criteria filters, subtasks count when their parent matches (see backlogJql).
// Parents among `issues` matched the JQL already; fetched `parents` are checked here, and
// subtasks of parents that don't match are dropped.
export function criteriaSubtasks(issues, parents, field, criteria) {
  const kept = parents.filter((p) => criteriaPicked(p, field, criteria))
  const ok = new Set([...issues, ...kept].map((i) => i.key))
  return {
    issues: issues.filter((i) => !i.fields.issuetype?.subtask || ok.has(i.fields.parent?.key)),
    parents: kept,
  }
}

// Jira's assignee-filter rule for subtasks. A subtask with the same assignee as its parent is
// left out (the parent stands for it). Otherwise it shows right under its parent; a parent that
// didn't match the filter itself comes from `parents` and is marked `context`.
export function nestSubtasks(issues, parents = []) {
  const byKey = new Map(issues.map((i) => [i.key, i]))
  for (const p of parents) byKey.set(p.key, { ...p, context: true })
  const out = []
  const placed = new Set()
  const place = (i) => placed.has(i.key) || (placed.add(i.key), out.push(i))
  for (const i of issues) {
    const f = i.fields
    if (!f.issuetype?.subtask) {
      place(i)
      continue
    }
    const parent = byKey.get(f.parent?.key)
    if (parent && parent.fields.assignee?.accountId === f.assignee?.accountId) continue
    if (parent) place(parent)
    place(i)
  }
  return out
}

// Jira's time units: a day is 8 hours, a week is 5 days.
const UNITS = [['w', 144000], ['d', 28800], ['h', 3600], ['m', 60]]

// 5400 → "1h 30m", as Jira writes durations.
export function formatDuration(sec) {
  const parts = []
  for (const [unit, n] of UNITS) {
    if (sec >= n) parts.push(Math.floor(sec / n) + unit)
    sec %= n
  }
  return parts.join(' ') || '0m'
}

// "2w 4d 6h 45m" (any subset, in that order, decimals allowed) → seconds; null if it isn't one.
export function parseDuration(text) {
  const m = /^\s*(?:([\d.]+)\s*w)?\s*(?:([\d.]+)\s*d)?\s*(?:([\d.]+)\s*h)?\s*(?:([\d.]+)\s*m)?\s*$/i.exec(text)
  if (!m || !m.slice(1).some(Boolean)) return null
  const sec = m.slice(1).reduce((s, v, i) => s + (v ? Number(v) * UNITS[i][1] : 0), 0)
  return Number.isFinite(sec) ? Math.round(sec) : null
}
