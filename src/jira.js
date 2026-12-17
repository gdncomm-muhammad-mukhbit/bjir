import { invoke } from '@tauri-apps/api/core'
import { onBeforeUnmount, onMounted, reactive, watch } from 'vue'
import { BASE, assetUrl } from './links.js'
import { backlogJql, criteriaSubtasks, jqlString, nestSubtasks, rankPeople } from './fields.js'

export const auth = reactive({ email: null, checked: false, expired: false })

export async function api(method, path, body) {
  try {
    return await invoke('jira', { method, path, body })
  } catch (e) {
    if (e === 'unauthorized' || e === 'not_logged_in') {
      auth.expired = e === 'unauthorized'
      auth.email = null
    }
    throw e
  }
}

export const openExternal = (url, inChrome = false) => invoke('open_external', { url, inChrome })

// Caches a request by key and forgets it on failure. After ttl ms it refetches in the
// background while callers keep getting the old value, so nothing waits on a refresh.
const cache = new Map()
function cached(key, fn, ttl = Infinity) {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < ttl) return hit.p
  const p = fn().catch((e) => {
    cache.delete(key)
    throw e
  })
  cache.set(key, { p, at: Date.now() })
  return hit ? hit.p : p
}
const enc = encodeURIComponent

const allFields = () => cached('fields', () => api('GET', '/rest/api/3/field'))
const sprintField = () =>
  allFields().then(
    (fs) => fs.find((f) => f.schema?.custom === 'com.pyxis.greenhopper.jira:gh-sprint')?.id,
  )

export const myself = () => cached('myself', () => api('GET', '/rest/api/3/myself'))

const ISSUE_FIELDS = [
  'summary', 'status', 'assignee', 'reporter', 'priority', 'labels', 'issuetype', 'parent',
  'subtasks', 'issuelinks', 'attachment', 'comment', 'description', 'created', 'updated',
  'fixVersions', 'components',
  // Time tracking with subtasks included, for Jira's "Include subtasks" box.
  'aggregatetimespent', 'aggregatetimeestimate', 'aggregatetimeoriginalestimate',
]

// The sidebar fields after the pinned ones: Jira's "Details" and "More fields" for ULP, in
// Jira's order, then the basics. Development is left out. Empty fields show as "None".
// ponytail: ULP's issue layout, hardcoded since Jira's layout config isn't in the public API
const DETAIL_FIELDS = [
  'assignee', 'reporter',
  'customfield_10050', // Affected Application
  'customfield_10078', // Actual End Date
  'customfield_10059', // Actual Production Date
  'customfield_10038', // Lower Env D-Date
  'customfield_10015', // Start date
  'customfield_10150', // End date
  'customfield_11438', // Dev PIC
  'customfield_10116', // QA PIC
  'customfield_12542', // Services
  'customfield_12575', // Test Case Required
  'customfield_10388', // Impacted Metric
  'priority',
  'customfield_10030', // Story Points
  'labels', 'components', 'fixVersions', 'parent', 'versions', 'duedate',
]

// Jira keeps each user's pinned fields per project as a comma-separated preference.
// Kept 10 minutes, so pins changed in Jira web show up soon without a request per issue.
const pinnedFields = (project) =>
  cached(`pinned:${project}`, () =>
    api('GET', `/rest/api/3/mypreferences?key=jira.user.issue.details.pinned-fields.${enc(project)}`)
      .then((v) => String(v).split(',').filter(Boolean))
      .catch((e) => {
        if (String(e).startsWith('HTTP 404')) return [] // nothing pinned in this project
        throw e
      }), 600_000)

export async function getIssue(key) {
  const [sf, pinned] = await Promise.all([sprintField(), pinnedFields(key.split('-')[0])])
  const details = [...DETAIL_FIELDS, sf, 'created', 'updated'].filter(Boolean)
  const fields = [...new Set([...ISSUE_FIELDS, ...details, ...pinned])].join(',')
  const issue = await api(
    'GET',
    `/rest/api/3/issue/${enc(key)}?expand=renderedFields,names&fields=${fields}`,
  )
  issue.pinned = pinned
  issue.details = details.filter((id) => !pinned.includes(id))
  return issue
}

export const searchIssues = (jql, nextPageToken) =>
  api('POST', '/rest/api/3/search/jql', {
    jql,
    maxResults: 50,
    nextPageToken,
    fields: ['summary', 'status', 'assignee', 'priority', 'issuetype', 'updated'],
  })

// The search bar's suggestions: issues viewed lately when the box is empty, else issues whose
// text matches (the last word may be unfinished), the most recently viewed first.
export const quickSearch = (text) =>
  api('POST', '/rest/api/3/search/jql', {
    jql: text
      ? `text ~ ${jqlString(`${text}*`)} ORDER BY lastViewed DESC, updated DESC`
      : 'issuekey in issueHistory() ORDER BY lastViewed DESC',
    maxResults: 8,
    fields: ['summary', 'status', 'issuetype'],
  }).then((r) => r.issues)

// ponytail: one board (Unified Loyalty Program), make it a setting if another board is needed
export const BOARD_ID = 448

const boardConfig = () => cached('board', async () => {
  const [config, fields] = await Promise.all([
    api('GET', `/rest/agile/1.0/board/${BOARD_ID}/configuration`),
    allFields(),
  ])
  return {
    points: config.estimation?.field?.fieldId,
    // Shown at the end of each backlog row's second line, like the board's card layout.
    criteria: fields.find((f) => f.name === 'Completion Criteria')?.id,
  }
})

// Completion Criteria's options, for the backlog filter. Jira's JQL value suggestions need no
// admin rights, unlike the field's option list; their labels may hold <b> marks and entities.
export const criteriaOptions = () => cached('criteria-options', async () => {
  const { criteria } = await boardConfig()
  if (!criteria) return []
  const cf = `cf[${criteria.replace('customfield_', '')}]`
  const r = await api('GET', `/rest/api/3/jql/autocompletedata/suggestions?fieldName=${enc(cf)}`)
  const text = (html) => new DOMParser().parseFromString(html, 'text/html').body.textContent
  return (r.results || []).map((o) => text(o.displayName))
})

export const boardSprints = () =>
  agileAll(`/rest/agile/1.0/board/${BOARD_ID}/sprint?state=active,future`, 'values')

async function agileAll(path, listKey, query = '') {
  const items = []
  for (;;) {
    const sep = path.includes('?') ? '&' : '?'
    const r = await api('GET', `${path}${sep}startAt=${items.length}&maxResults=200${query}`)
    items.push(...r[listKey])
    if (r.isLast || !r[listKey].length || items.length >= (r.total ?? Infinity)) return items
  }
}

// The backlog page's sections: active and future sprints in board order, then the backlog.
// Issues come separately per section (getSectionIssues), so collapsed ones cost nothing.
export async function getBacklog() {
  const [{ points, criteria }, sprints] = await Promise.all([boardConfig(), boardSprints()])
  const groups = [...sprints, { id: 'backlog', name: 'Backlog', state: 'backlog' }]
  return { groups, points, criteria }
}

// One section's issues in board rank order. Subtasks are left out, as on Jira's backlog page,
// unless filtering by assignee: then matching subtasks come too, following Jira's rule in
// nestSubtasks. Jira already returns each subtask right after where its parent ranks.
export async function getSectionIssues(id, assignees = [], picked = []) {
  const { points, criteria } = await boardConfig()
  const fields = [
    'summary', 'status', 'epic', 'priority', 'assignee', 'issuetype', 'labels', 'components',
    'flagged', 'subtasks', 'parent', points, criteria,
  ].filter(Boolean)
  const jql = backlogJql(assignees, criteria, picked)
  const query = `&jql=${enc(jql)}&fields=${fields}`
  const board = `/rest/agile/1.0/board/${BOARD_ID}`
  const path = id === 'backlog' ? `${board}/backlog` : `${board}/sprint/${id}/issue`
  const issues = await agileAll(path, 'issues', query)
  if (!assignees.length) return issues
  // Parents of matching subtasks that didn't match themselves; a subtask sits in its parent's
  // section, so the same section endpoint finds them.
  const keys = new Set(issues.map((i) => i.key))
  const missing = [...new Set(issues
    .filter((i) => i.fields.issuetype?.subtask && !keys.has(i.fields.parent?.key))
    .map((i) => i.fields.parent?.key).filter(Boolean))]
  const parents = missing.length
    ? await agileAll(path, 'issues', `&jql=${enc(`key in (${missing.join(',')})`)}&fields=${fields}`)
    : []
  if (!criteria || !picked.length) return nestSubtasks(issues, parents)
  const kept = criteriaSubtasks(issues, parents, criteria, picked)
  return nestSubtasks(kept.issues, kept.parents)
}

// Which fields can be edited and how. Big (~230 KB, mostly version lists), so the issue page
// loads it after showing the issue. Jira answers per issue, but nearly all of it comes from the
// project's setup for the issue type, so one copy per project + type is kept until the app
// closes. An answer with nothing editable (e.g. a locked status) isn't kept, so one locked
// issue can't make the whole type look read-only.
export function getEditmeta(key, typeId) {
  const id = `editmeta:${key.split('-')[0]}:${typeId}`
  return cached(id, () => api('GET', `/rest/api/3/issue/${enc(key)}/editmeta`).then((r) => r.fields))
    .then((fields) => {
      if (!Object.keys(fields || {}).length) cache.delete(id)
      return fields
    })
}

// Jira's create dialog: recent projects, a project's work types and a type's fields.
export const recentProjects = () => cached('recent-projects', () =>
  api('GET', '/rest/api/3/project/recent?maxResults=20'), 3_600_000)
export const createTypes = (project) => cached(`create-types:${project}`, () =>
  api('GET', `/rest/api/3/issue/createmeta/${enc(project)}/issuetypes?maxResults=100`)
    .then((r) => r.issueTypes ?? r.values ?? []), 600_000)
export const createFields = (project, typeId) => cached(`create-fields:${project}:${typeId}`, () =>
  api('GET', `/rest/api/3/issue/createmeta/${enc(project)}/issuetypes/${enc(typeId)}?maxResults=200`)
    .then((r) => r.fields ?? r.values ?? []), 600_000)
// v3: the description and other rich text go in Jira's document format (ADF), as the editor makes it.
export const createIssue = (fields) => api('POST', '/rest/api/3/issue', { fields })
// The issue's whole changelog (History), oldest first, a page of 100 at a time.
export async function getChangelog(key) {
  const all = []
  for (let at = 0; ; at += 100) {
    const page = await api('GET', `/rest/api/3/issue/${enc(key)}/changelog?startAt=${at}&maxResults=100`)
    all.push(...page.values)
    if (page.isLast || !page.values.length) return all
  }
}
// Every field of an issue, for cloning it.
export const getIssueAll = (key) => api('GET', `/rest/api/3/issue/${enc(key)}`)
// Like Jira's clone: the copy "clones" the original.
export const linkClone = (copy, original) => api('POST', '/rest/api/2/issueLink', {
  type: { name: 'Cloners' }, inwardIssue: { key: copy }, outwardIssue: { key: original },
})

export const getTransitions = (key) =>
  api('GET', `/rest/api/3/issue/${enc(key)}/transitions`).then((r) => r.transitions)

// Assignees of an issue's subtasks, by key (null: unassigned).
export const subtaskAssignees = (key) =>
  api('POST', '/rest/api/3/search/jql', { jql: `parent = "${key}"`, maxResults: 100, fields: ['assignee'] })
    .then((r) => Object.fromEntries(r.issues.map((i) => [i.key, i.fields.assignee ?? null])))

export const doTransition = (key, id) =>
  api('POST', `/rest/api/3/issue/${enc(key)}/transitions`, { transition: { id } })

// The body is Jira's document format (ADF), so v3. parentId makes it a reply in Jira's threads;
// that field isn't documented, so if Jira refuses it the reply goes in as a plain comment.
export async function addComment(key, body, parentId) {
  const path = `/rest/api/3/issue/${enc(key)}/comment`
  if (!parentId) return api('POST', path, { body })
  try {
    return await api('POST', path, { body, parentId: Number(parentId) })
  } catch (e) {
    if (!/parentId/i.test(String(e))) throw e
    return api('POST', path, { body })
  }
}

// v2 so plain-text fields take a string instead of Atlassian's document format.
export const editIssue = (key, body) => api('PUT', `/rest/api/2/issue/${enc(key)}`, body)
// v3 so the description goes in Jira's document format (ADF), as the editor makes it.
export const setDescription = (key, adf) =>
  api('PUT', `/rest/api/3/issue/${enc(key)}`, { fields: { description: adf } })

// People on the issues I worked on in the last 90 days, most shared issues first. Used to rank
// people search, since Jira's own order ignores who you work with.
// Kept an hour. ponytail: the people fields are ULP's (Dev PIC, QA PIC)
export const collaborators = () => cached('collaborators', async () => {
  const r = await api('POST', '/rest/api/3/search/jql', {
    jql: 'updated >= -90d AND (assignee = currentUser() OR reporter = currentUser() OR '
      + 'cf[11438] = currentUser() OR cf[10116] = currentUser() OR watcher = currentUser()) '
      + 'ORDER BY updated DESC',
    maxResults: 100,
    fields: ['assignee', 'reporter', 'customfield_11438', 'customfield_10116'],
  })
  return rankPeople(r.issues)
}, 3_600_000)

// Logs time spent. newEstimate sets the time remaining; without it Jira takes the time spent
// off the remaining estimate itself.
export const logWork = (key, timeSpent, newEstimate, started) =>
  api('POST', `/rest/api/3/issue/${enc(key)}/worklog?${newEstimate
    ? `adjustEstimate=new&newEstimate=${enc(newEstimate)}`
    : 'adjustEstimate=auto'}`, { timeSpent, started })

// Assignee search only lists people who can be assigned this issue, like Jira's picker.
export const searchUsers = (query, assignableFor) =>
  api('GET', assignableFor
    ? `/rest/api/3/user/assignable/search?issueKey=${enc(assignableFor)}&maxResults=20&query=${enc(query)}`
    : `/rest/api/3/user/search?maxResults=20&query=${enc(query)}`,
  ).then((us) => us.filter((u) => u.accountType === 'atlassian' && u.active))

export const assign = (key, accountId) =>
  api('PUT', `/rest/api/3/issue/${enc(key)}/assignee`, { accountId })

// Jira's rendered HTML points images at gdncomm (needs login) and some links at relative paths.
export function cleanHtml(html) {
  if (!html) return ''
  const t = document.createElement('template')
  t.innerHTML = html
  // Jira sanitizes this server-side and the CSP blocks inline scripts; this is a backstop,
  // since a script here could call Jira with the user's token. style/link would restyle the
  // whole app, meta/base could send the window to another page, and an image map's links get past
  // the app's link handling (it only catches <a>).
  t.content.querySelectorAll('script, iframe, frame, object, embed, form, style, link, meta, base, map, area')
    .forEach((el) => el.remove())
  t.content.querySelectorAll('*').forEach((el) => {
    for (const { name, value } of [...el.attributes]) {
      if (name.startsWith('on') || /^\s*javascript:/i.test(value)) el.removeAttribute(name)
    }
  })
  t.content.querySelectorAll('img[src]').forEach((img) => {
    img.setAttribute('src', assetUrl(img.getAttribute('src')))
  })
  // Links keep only web, mail and in-page addresses; anything else (jira:, data:…) loses its href.
  t.content.querySelectorAll('[href]').forEach((a) => {
    const h = a.getAttribute('href').trim()
    if (h.startsWith('/') && !h.startsWith('//')) a.setAttribute('href', BASE + h)
    else if (!/^(https?:|mailto:|#)/i.test(h)) a.removeAttribute('href')
  })
  return t.innerHTML
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
export function ago(iso) {
  const s = (new Date(iso) - Date.now()) / 1000
  for (const [unit, n] of [['year', 31536000], ['month', 2592000], ['week', 604800],
    ['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), unit)
  }
  return 'just now'
}

// Same day-month-year style as the rest of the app ("8 Dec 2026, 14:05").
export const fullDate = (iso) => new Date(iso).toLocaleString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
})

// Closes a menu like the field editors: a mousedown outside it (inside(target) is false), or Esc,
// caught first so the drawer doesn't also close. Listens only while isOpen() is true.
export function useDismiss(isOpen, inside, close) {
  const handler = (e) => {
    if (e.type === 'keydown' ? e.key !== 'Escape' : inside(e.target)) return
    if (e.type === 'keydown') e.stopPropagation()
    close()
  }
  const listen = (on) => {
    const fn = on ? addEventListener : removeEventListener
    fn('mousedown', handler)
    fn('keydown', handler, true)
  }
  watch(() => !!isOpen(), listen)
  onBeforeUnmount(() => listen(false))
}

// Loads on mount and again on ⌘R / the reload button (nonce), both showing the loading
// skeletons, and quietly when a tab older than a minute comes back into view.
// load(quiet) keeps the old data on screen while it refreshes.
export function useAutoRefresh(props, load) {
  let loadedAt = 0
  const run = async (quiet) => {
    loadedAt = Date.now()
    await load(quiet)
  }
  onMounted(() => run(false))
  watch(() => props.nonce, () => run(false))
  watch(() => props.active, (on) => on && Date.now() - loadedAt > 60_000 && run(true))
  return run
}

export const statusClass = (status) => 'lz-' + (status?.statusCategory?.colorName || 'blue-gray')
