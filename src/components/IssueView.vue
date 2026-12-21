<script setup>
import { computed, nextTick, ref } from 'vue'
import {
  getIssue, getEditmeta, doTransition, subtaskAssignees, addComment, assign, editIssue, setDescription, logWork, myself,
  openExternal, cleanHtml, useAutoRefresh, ago, fullDate, statusClass,
} from '../jira.js'
import { editKind, formatDuration, shortDate, threadComments, ttPercent } from '../fields.js'
import { fromAdf, isEmptyAdf } from '../adf.js'
import { assetUrl, issueUrl, keyLabel } from '../links.js'
import FieldEditor from './FieldEditor.vue'
import TimeTrackingModal from './TimeTrackingModal.vue'
import Icon from './Icon.vue'
import StatusMenu from './StatusMenu.vue'
import RichEditor from './RichEditor.vue'
import { sideWidth } from '../resize.js'

const props = defineProps({ issueKey: String, active: Boolean, nonce: Number })
const emit = defineEmits(['title', 'icon', 'clone', 'history'])

const issue = ref(null)
const error = ref('')
const notice = ref('')
const busy = ref(false)
const me = ref(null)
const editing = ref(null)
// "More fields" starts folded on every issue.
const moreOpen = ref(false)
const toggleMore = () => (moreOpen.value = !moreOpen.value)
const editmeta = ref(null)
// Subtask key → assignee (null: unassigned). The issue's subtasks field leaves assignees out.
const subAssignees = ref({})

const f = computed(() => issue.value?.fields || {})
// Jira's "Include subtasks" box under time tracking: one choice for every issue, kept.
const withSubs = ref(localStorage.getItem('tt-subtasks') !== 'false')
const toggleSubs = () => localStorage.setItem('tt-subtasks', (withSubs.value = !withSubs.value))
const hasSubs = computed(() => !!f.value.subtasks?.length)
// Done issues show their time tracking bar in green, like Jira.
const done = computed(() => f.value.status?.statusCategory?.key === 'done')
const r = computed(() => issue.value?.renderedFields || {})
const rawComments = computed(() => f.value.comment?.comments || [])
const comments = computed(() => {
  const html = r.value.comment?.comments || []
  return threadComments(rawComments.value.map((c, i) => ({ ...c, html: cleanHtml(html[i]?.body) })))
})
const descHtml = computed(() => cleanHtml(r.value.description))
const links = computed(() =>
  (f.value.issuelinks || []).map((l) => ({
    id: l.id,
    label: l.outwardIssue ? l.type.outward : l.type.inward,
    issue: l.outwardIssue || l.inwardIssue,
  })),
)

// Turns any field value into something the sidebar can show, by its shape.
function display(id) {
  const v = f.value[id]
  const empty = { type: 'text', text: 'None', muted: true }
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return empty
  // Like Jira: the estimate as a gray pill, time tracking as a bar with logged/remaining.
  if (id === 'timeoriginalestimate' || id === 'timeestimate' || id === 'timespent') {
    return { type: 'chips', items: [formatDuration(v)] }
  }
  if (id === 'timetracking') {
    const subs = hasSubs.value && withSubs.value
    const spent = (subs ? f.value.aggregatetimespent : v.timeSpentSeconds) || 0
    const left = (subs ? f.value.aggregatetimeestimate : v.remainingEstimateSeconds) || 0
    const original = subs ? f.value.aggregatetimeoriginalestimate : v.originalEstimateSeconds
    return {
      type: 'tt',
      pct: ttPercent(spent, left, original),
      logged: spent ? `${formatDuration(spent)} logged` : 'No time logged',
      remaining: left ? `${formatDuration(left)} remaining` : '',
    }
  }
  if (v.type === 'doc') return { type: 'html', html: cleanHtml(r.value[id]) }
  if (v.accountId) return { type: 'user', user: v }
  if (v.key && v.fields) return { type: 'issue', key: v.key, text: v.fields.summary }
  if (v.iconUrl && v.name) return { type: 'icon', icon: v.iconUrl, text: v.name }
  if (Array.isArray(v)) {
    if (v[0]?.accountId) return { type: 'text', text: v.map((u) => u.displayName).join(', ') }
    if (typeof v[0] === 'string') return { type: 'chips', items: v }
    const names = v.map((x) => (x.name || x.value || x.displayName || '') +
      (x.state === 'closed' ? ' (closed)' : ''))
    return { type: 'text', text: names.join(', ') }
  }
  if (typeof v === 'object') return { type: 'text', text: v.value || v.name || v.displayName || JSON.stringify(v) }
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
    if (id === 'created' || id === 'updated') return { type: 'text', text: ago(v), title: fullDate(v) }
    return { type: 'text', text: fullDate(v) }
  }
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    return { type: 'text', text: shortDate(new Date(v + 'T00:00')) }
  }
  return { type: 'text', text: String(v) }
}

function rows(ids) {
  const em = editmeta.value || {}
  return ids.map((id) => {
    const meta = em[id === 'timeoriginalestimate' ? 'timetracking' : id]
    return { id, meta, edit: editKind(id, meta), name: issue.value.names?.[id] || id[0].toUpperCase() + id.slice(1), ...display(id) }
  })
}

// Time tracking opens Jira's dialog instead of an inline editor.
const timeModal = ref(false)
function startEdit(row, e) {
  if (!row.edit || busy.value || e.target.closest('a')) return
  if (row.edit === 'time') timeModal.value = true
  else editing.value = row.id
}

function saveTime({ spent, remaining, started }) {
  timeModal.value = false
  act(() => (spent
    ? logWork(props.issueKey, spent, remaining, started)
    : editIssue(props.issueKey, { update: { timetracking: [{ edit: { remainingEstimate: remaining || '0m' } }] } })))
}

function saveField(body) {
  editing.value = null
  act(() => editIssue(props.issueKey, body))
}
const pinnedRows = computed(() => (issue.value ? rows(issue.value.pinned) : []))
const detailRows = computed(() => (issue.value ? rows(issue.value.details) : []))

async function load(quiet) {
  if (!quiet) issue.value = null
  error.value = ''
  try {
    issue.value = await getIssue(props.issueKey)
    emit('title', `${props.issueKey} ${issue.value.fields.summary}`)
    emit('icon', issue.value.fields.issuetype?.iconUrl)
    if (issue.value.fields.subtasks?.length) {
      subtaskAssignees(props.issueKey).then((m) => (subAssignees.value = m)).catch(() => {})
    }
    if (!editmeta.value) getEditmeta(props.issueKey, issue.value.fields.issuetype?.id).then((m) => (editmeta.value = m)).catch(() => {})
  } catch (e) {
    error.value = String(e)
  }
  myself().then((m) => (me.value = m)).catch(() => {})
}
const reload = useAutoRefresh(props, load)

// fail: where the error shows; the notice next to the status button by default.
async function act(fn, done, fail = (m) => (notice.value = m)) {
  busy.value = true
  notice.value = ''
  rowErrors.value = {}
  try {
    await fn()
    if (done) notice.value = done
    await load(true)
  } catch (e) {
    fail(String(e))
  } finally {
    busy.value = false
  }
}

// Moves this issue or one of its subtasks; the issue reload brings both new statuses. A
// subtask's error shows on its row (rowErrors), where the change was made.
const rowErrors = ref({})
const rowError = (key) => (m) => (rowErrors.value = { ...rowErrors.value, [key]: m })
const transition = (key, t) =>
  act(() => doTransition(key, t.id), null, key === props.issueKey ? undefined : rowError(key))

const assignToMe = () => act(async () => assign(props.issueKey, (await myself()).accountId))

// The comment box at the top, or a reply box under a thread (replyTo: the thread's first
// comment and who's being answered). Errors show under the box they came from.
const composer = ref(null)
const replyEditor = ref(null)
const replyTo = ref(null)
const commentError = ref({ at: null, text: '' })
function sendComment(editor, parentId = null) {
  const body = editor?.adf()
  if (!body || isEmptyAdf(body) || busy.value) return
  commentError.value = { at: null, text: '' }
  act(async () => {
    await addComment(props.issueKey, body, parentId)
    editor.clear()
    replyTo.value = null
  }, null, (m) => (commentError.value = { at: parentId, text: m }))
}
// Replies go to the thread's first comment, starting with an @mention of who's answered.
async function startReply(thread, c) {
  replyTo.value = { id: thread.id, user: c.author }
  await nextTick()
  if (c.author?.accountId) replyEditor.value.mention(c.author)
  else replyEditor.value.focus()
}

// Title and description edit only from their Edit buttons, not by clicking the text.
// editText: 'title' or 'desc' while one is open. textError: what went wrong, shown under it.
const editText = ref(null)
const textError = ref('')
const titleDraft = ref('')
const descEditor = ref(null)
const canEdit = (id) => !!editmeta.value?.[id]
async function startTextEdit(which) {
  textError.value = ''
  if (which === 'desc') {
    const html = fromAdf(issue.value.fields.description)
    if (html == null) {
      textError.value = 'This description has images, panels or other content bjir can\'t edit yet. Use Open in browser to edit it.'
      return
    }
    editText.value = 'desc'
    await nextTick()
    descEditor.value.load(html)
    descEditor.value.focus()
  } else {
    titleDraft.value = issue.value.fields.summary
    editText.value = 'title'
  }
}
function saveText() {
  if (busy.value) return
  const which = editText.value
  let fn
  if (which === 'title') {
    const summary = titleDraft.value.trim()
    if (!summary) return
    if (summary === issue.value.fields.summary) return (editText.value = null)
    fn = () => editIssue(props.issueKey, { fields: { summary } })
  } else {
    const adf = descEditor.value.adf()
    fn = () => setDescription(props.issueKey, isEmptyAdf(adf) ? null : adf)
  }
  textError.value = ''
  act(async () => {
    await fn()
    editText.value = null
  }, null, (m) => (textError.value = m))
}
const vFocusEl = { mounted: (el) => el.focus() }

// Line widths for the loading skeleton, so it doesn't look like one repeated block.
const SKELETON = ['72%', '55%', '84%', '46%']

// Copy link: the issue's (the icon after the key in the crumbs, like Jira's) or a comment's.
// copied: which one was just copied ('issue' or a comment id), for the "Copied" label.
const copied = ref(null)
async function copyLink(url, id) {
  try {
    await navigator.clipboard.writeText(url)
  } catch {
    return (notice.value = "Couldn't copy the link")
  }
  copied.value = id
  setTimeout(() => copied.value === id && (copied.value = null), 1500)
}
const commentUrl = (c) => `${issueUrl(props.issueKey)}?focusedCommentId=${c.id}`
</script>

<template>
  <div class="issue">
    <div v-if="error" class="error">{{ error }} <button @click="reload(false)">Retry</button></div>
    <div v-else-if="!issue" class="cols skel-page" aria-hidden="true">
      <main>
        <div class="crumbs"><span class="skel" style="width: 90px" /></div>
        <span class="skel skel-title" />
        <div class="actions"><span class="skel skel-btn" /><span class="skel skel-btn" /></div>
        <section>
          <span v-for="w in SKELETON" :key="w" class="skel skel-line" :style="{ width: w }" />
        </section>
      </main>
      <div />
      <aside class="side-card">
        <span class="skel skel-h3" />
        <dl>
          <template v-for="w in SKELETON" :key="w">
            <dt><span class="skel" /></dt>
            <dd><span class="skel" :style="{ width: w }" /></dd>
          </template>
        </dl>
      </aside>
    </div>
    <div v-else class="cols">
      <main>
      <div class="crumbs">
        <!-- Like Jira's breadcrumbs: icon + key links that open in a new tab. -->
        <template v-if="f.parent">
          <a class="crumb" :href="issueUrl(f.parent.key)" target="_blank" :title="f.parent.fields?.summary">
            <img class="icon" :src="assetUrl(f.parent.fields?.issuetype?.iconUrl)" alt="" />{{ f.parent.key }}
          </a>
          <span class="muted">/</span>
        </template>
        <a class="crumb" :href="issueUrl(issueKey)" target="_blank" :title="f.issuetype?.name">
          <img class="icon" :src="assetUrl(f.issuetype?.iconUrl)" alt="" />{{ issueKey }}
        </a>
        <button class="copy-link tip" :data-tip="copied === 'issue' ? 'Copied' : 'Copy link'" aria-label="Copy link"
          @click="copyLink(issueUrl(issueKey), 'issue')"><Icon name="link" /></button>
      </div>
      <form v-if="editText === 'title'" class="title-edit" @submit.prevent="saveText">
        <input v-model="titleDraft" v-focus-el maxlength="255" @keydown.esc.stop="editText = null" />
        <button type="submit" class="primary" :disabled="busy || !titleDraft.trim()">Save</button>
        <button type="button" @click="editText = null">Cancel</button>
      </form>
      <div v-else class="title-row">
        <h1>{{ f.summary }}</h1>
        <button v-if="canEdit('summary')" class="edit-btn" title="Edit title" :disabled="busy || !!editText"
          @click="startTextEdit('title')"><Icon name="edit" /></button>
      </div>
      <p v-if="textError && editText === 'title'" class="error">{{ textError }}</p>

      <div class="actions">
        <StatusMenu :issue-key="issueKey" :status="f.status" :disabled="busy"
          @pick="(t) => transition(issueKey, t)" @error="(m) => (notice = m)" />
        <button v-if="me && f.assignee?.accountId !== me.accountId" :disabled="busy"
          @click="assignToMe">Assign to me</button>
        <button @click="emit('clone', issueKey)">Clone</button>
        <button @click="emit('history', issueKey)">History</button>
        <button @click="openExternal(issueUrl(issueKey), true)">Open in browser</button>
        <span v-if="notice" class="notice">{{ notice }}</span>
      </div>

      <section>
        <div class="section-head">
          <h3>Description</h3>
          <button v-if="canEdit('description') && editText !== 'desc'" class="edit-btn" title="Edit description"
            :disabled="busy || !!editText" @click="startTextEdit('desc')"><Icon name="edit" />Edit</button>
        </div>
        <p v-if="textError && editText !== 'title'" class="error desc-error">{{ textError }}</p>
        <div v-if="editText === 'desc'" class="composer">
          <RichEditor ref="descEditor" class="desc-editor" :placeholder="keyLabel('Add a description… ⌘↩ to save')"
            @submit="saveText" @cancel="editText = null" />
          <div class="editor-btns">
            <button class="primary" :disabled="busy" @click="saveText">Save</button>
            <button @click="editText = null">Cancel</button>
          </div>
        </div>
        <template v-else>
          <div v-if="r.description" class="rich" v-html="descHtml" />
          <p v-else class="muted">No description</p>
        </template>
      </section>

      <section v-if="f.attachment?.length">
        <h3>Attachments ({{ f.attachment.length }})</h3>
        <div class="attachments">
          <a v-for="a in f.attachment" :key="a.id" class="att" :href="a.content"
            :title="a.filename">
            <img v-if="a.thumbnail" :src="assetUrl(a.thumbnail)" alt="" loading="lazy" />
            <span v-else class="att-ext">{{ a.filename.split('.').pop() }}</span>
            <span class="att-name">{{ a.filename }}</span>
          </a>
        </div>
      </section>

      <section v-if="f.subtasks?.length">
        <h3>Subtasks</h3>
        <div class="subtasks">
          <a v-for="s in f.subtasks" :key="s.id" class="row subtask" :href="issueUrl(s.key)">
            <img class="icon" :src="assetUrl(s.fields.issuetype?.iconUrl)" alt="" />
            <span class="key">{{ s.key }}</span>
            <span class="summary">{{ s.fields.summary }}</span>
            <span v-if="subAssignees[s.key]" class="tip tip-left" :data-tip="subAssignees[s.key].displayName">
              <img class="avatar" :src="subAssignees[s.key].avatarUrls['24x24']" alt="" />
            </span>
            <span v-else-if="subAssignees[s.key] === null" class="avatar none tip tip-left"
              data-tip="Unassigned" />
            <span v-else class="avatar" />
            <StatusMenu :issue-key="s.key" :status="s.fields.status" :disabled="busy" compact
              @pick="(t) => transition(s.key, t)" @error="rowError(s.key)" />
            <span v-if="rowErrors[s.key]" class="row-error">{{ rowErrors[s.key] }}</span>
          </a>
        </div>
      </section>

      <section v-if="links.length">
        <h3>Linked issues</h3>
        <a v-for="l in links" :key="l.id" class="row compact" :href="issueUrl(l.issue.key)">
          <span class="muted link-label">{{ l.label }}</span>
          <span class="key">{{ l.issue.key }}</span>
          <span class="summary">{{ l.issue.fields.summary }}</span>
          <span class="lozenge" :class="statusClass(l.issue.fields.status)">
            {{ l.issue.fields.status?.name }}
          </span>
        </a>
      </section>

      <section>
        <h3>Comments ({{ rawComments.length }})</h3>
        <div class="composer">
          <RichEditor ref="composer" :placeholder="keyLabel('Add a comment… ⌘↩ to send')" @submit="sendComment(composer)" />
          <button class="primary" :disabled="busy || composer?.empty !== false" @click="sendComment(composer)">Comment</button>
          <p v-if="commentError.text && commentError.at == null" class="error">{{ commentError.text }}</p>
        </div>
        <div v-for="t in comments" :key="t.id" class="comment">
          <div v-for="c in [t, ...t.replies]" :key="c.id" :class="{ reply: c !== t }">
            <div class="comment-head">
              <img :src="c.author?.avatarUrls?.['24x24']" alt="" />
              <strong>{{ c.author?.displayName }}</strong>
              <span class="muted" :title="fullDate(c.created)">{{ ago(c.created) }}</span>
            </div>
            <div class="rich" v-html="c.html" />
            <div class="comment-actions">
              <button @click="startReply(t, c)"><Icon name="reply" :size="14" />Reply</button>
              <button @click="copyLink(commentUrl(c), c.id)">
                <Icon name="link" :size="14" />{{ copied === c.id ? 'Copied' : 'Copy link' }}
              </button>
            </div>
          </div>
          <div v-if="replyTo?.id === t.id" class="composer reply">
            <RichEditor :ref="(el) => (replyEditor = el)" :placeholder="keyLabel(`Reply to ${replyTo.user?.displayName || 'this thread'}… ⌘↩ to send`)"
              @submit="sendComment(replyEditor, t.id)" @cancel="replyTo = null" />
            <div class="editor-btns">
              <button class="primary" :disabled="busy || replyEditor?.empty !== false"
                @click="sendComment(replyEditor, t.id)">Reply</button>
              <button @click="replyTo = null">Cancel</button>
            </div>
            <p v-if="commentError.text && commentError.at === t.id" class="error">{{ commentError.text }}</p>
          </div>
        </div>
      </section>
      </main>
      <div class="col-resizer" title="Drag to resize, double-click to reset"
        @mousedown="sideWidth.start" @dblclick="sideWidth.reset" />

      <aside class="side-card">
        <template v-for="group in [{ title: 'Pinned fields', rows: pinnedRows }, { title: 'More fields', rows: detailRows, fold: true }]" :key="group.title">
          <button v-if="group.fold && group.rows.length" class="fold-head" @click="toggleMore">
            <h3>{{ group.title }}</h3>
            <span class="chev" :class="{ open: moreOpen }"><Icon name="chevron" :size="14" /></span>
          </button>
          <h3 v-else-if="group.rows.length">{{ group.title }}</h3>
          <Transition name="expand">
          <div v-if="group.rows.length && (!group.fold || moreOpen)" class="fold-body">
          <dl>
            <template v-for="row in group.rows" :key="row.id">
              <dt>{{ row.name }}</dt>
              <dd v-if="editing === row.id">
                <FieldEditor :id="row.id" :kind="row.edit" :meta="row.meta" :value="f[row.id]"
                  :issue-key="issueKey" :timetracking="f.timetracking"
                  @save="saveField" @cancel="editing = null" />
              </dd>
              <dd v-else :class="{ editable: row.edit }" :title="row.title"
                @click="startEdit(row, $event)">
                <span v-if="row.type === 'user'" class="person">
                  <img :src="row.user.avatarUrls?.['24x24']" alt="" />{{ row.user.displayName }}
                </span>
                <span v-else-if="row.type === 'icon'" class="person">
                  <img :src="assetUrl(row.icon)" alt="" />{{ row.text }}
                </span>
                <template v-else-if="row.type === 'chips'">
                  <span v-for="c in row.items" :key="c" class="chip">{{ c }}</span>
                </template>
                <div v-else-if="row.type === 'html'" class="rich" v-html="row.html" />
                <div v-else-if="row.type === 'tt'" class="tt-mini">
                  <div class="tt-bar" :class="{ done }"><span :style="{ width: row.pct + '%' }" /></div>
                  <div class="tt-legend"><span>{{ row.logged }}</span><span>{{ row.remaining }}</span></div>
                  <label v-if="hasSubs" class="tt-subs" @click.stop>
                    <input type="checkbox" :checked="withSubs" @change="toggleSubs" />Include subtasks
                  </label>
                </div>
                <template v-else-if="row.type === 'issue'">
                  <a :href="issueUrl(row.key)">{{ row.key }}</a> {{ row.text }}
                </template>
                <span v-else :class="{ muted: row.muted }">{{ row.text }}</span>
              </dd>
            </template>
          </dl>
          </div>
          </Transition>
        </template>
      </aside>
      <TimeTrackingModal v-if="timeModal" :tt="f.timetracking" :done="done" @save="saveTime"
        @close="timeModal = false" />
    </div>
  </div>
</template>
