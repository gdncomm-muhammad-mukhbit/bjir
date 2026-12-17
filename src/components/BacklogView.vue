<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import {
  collaborators, criteriaOptions, getBacklog, getSectionIssues, useAutoRefresh, useDismiss, statusClass,
} from '../jira.js'
import { assetUrl, issueUrl } from '../links.js'
import Icon from './Icon.vue'

const props = defineProps({ active: Boolean, nonce: Number })

const data = ref(null)
const error = ref('')
const query = ref('')
const openSubtasks = reactive({})
// Which sections are open, for this tab's life. The topmost sprint and the active sprint start
// open; the rest start collapsed and load their issues when opened.
const open = reactive({})
// Assignee filter: account ids picked from the avatar row. Applied by Jira (JQL), not locally.
const people = ref([])
const assignees = ref([])
onMounted(() => collaborators().then((us) => (people.value = us)).catch(() => {}))
// The first few show as overlapping avatars, as on Jira's backlog; the rest sit behind "+N".
const SHOWN = 6
const morePicked = computed(() =>
  people.value.slice(SHOWN).some((u) => assignees.value.includes(u.accountId)))
// Completion criteria filter: picked option values, null for "None". Also applied by Jira.
// The options load when the menu opens, until they load once.
const picked = ref([])
const options = ref(null)
const optionsFailed = ref(false)
// Which filter menu is open: 'people', 'criteria' or null.
const menuOpen = ref(null)
function toggleMenu(name) {
  menuOpen.value = menuOpen.value === name ? null : name
  if (menuOpen.value === 'criteria' && !options.value) {
    optionsFailed.value = false
    criteriaOptions().then((o) => (options.value = o)).catch(() => (optionsFailed.value = true))
  }
}
useDismiss(() => menuOpen.value, (t) => t.closest('.menu'), () => (menuOpen.value = null))

// Jira's epic color keys. 2, 10 and 12 checked against Jira's backlog; the rest are close guesses.
const EPIC_COLORS = {
  color_1: '#8f7ee7', color_2: '#f79232', color_3: '#d39c3f', color_4: '#3b7fc4',
  color_5: '#4a6785', color_6: '#8eb021', color_7: '#ac707a', color_8: '#654982',
  color_9: '#f15c75', color_10: '#579dff', color_11: '#22a06b', color_12: '#8590a2',
  color_13: '#1d7afc', color_14: '#e774bb',
}

// Loads one section's issues into g. Second-line text is worked out here, once per load.
// Only the newest request per section may write, so fast filter clicks can't land out of order.
async function fetchSection(g, criteria) {
  const req = (g.req = (g.req || 0) + 1)
  g.loading = true
  g.error = ''
  try {
    const issues = await getSectionIssues(g.id, assignees.value, picked.value)
    if (req !== g.req) return
    for (const i of issues) {
      i.comps = (i.fields.components || []).map((c) => c.name).join(', ')
      i.criteria = criteria && i.fields[criteria]?.value
    }
    g.issues = issues
  } catch (e) {
    if (req === g.req) g.error = String(e)
  } finally {
    if (req === g.req) g.loading = false
  }
}

// Open sections reload with the new filter; closed ones drop their list and load when opened.
function toggleAssignee(id) {
  const a = assignees.value
  assignees.value = a.includes(id) ? a.filter((x) => x !== id) : [...a, id]
  refilter()
}
function togglePick(v) {
  const p = picked.value
  picked.value = p.includes(v) ? p.filter((x) => x !== v) : [...p, v]
  refilter()
}
function clearFilters() {
  assignees.value = []
  picked.value = []
  refilter()
}
function refilter() {
  if (!data.value) return
  for (const g of data.value.groups) {
    g.issues = null
    if (open[g.id]) fetchSection(g, data.value.criteria)
    else {
      g.req = (g.req || 0) + 1 // drops a load still on its way with the old filter
      g.loading = false
    }
  }
}

// A refresh reloads only the open sections; closed ones reload when opened again.
async function load(quiet) {
  // A reload (⌘R) keeps the section headers and puts loading rows in the open sections.
  const reloading = !quiet && data.value
  if (reloading) for (const g of data.value.groups) if (open[g.id]) g.issues = null
  error.value = ''
  const filter = [assignees.value, picked.value]
  try {
    const d = await getBacklog()
    d.groups = d.groups.map((g, n) => {
      open[g.id] ??= n === 0 || g.state === 'active'
      return { ...g, issues: null, loading: false, error: '' }
    })
    // First load shows the sections right away with loading rows; a refresh or reload keeps
    // what's on screen and swaps in the new lists when they arrive.
    const swap = quiet || reloading
    if (!swap) data.value = d
    const target = swap ? d : data.value
    await Promise.all(target.groups.filter((g) => open[g.id]).map((g) => fetchSection(g, d.criteria)))
    data.value = target
    // A filter click or section opened during a refresh acted on the old lists: redo it here.
    if (assignees.value !== filter[0] || picked.value !== filter[1]) refilter()
    else for (const g of target.groups) if (open[g.id] && !g.issues && !g.loading) fetchSection(g, d.criteria)
  } catch (e) {
    error.value = String(e)
  }
}
const reload = useAutoRefresh(props, load)

const isCollapsed = (g) => !open[g.id]
function toggle(g) {
  open[g.id] = !open[g.id]
  const src = data.value.groups.find((x) => x.id === g.id)
  if (open[g.id] && !src.issues && !src.loading) fetchSection(src, data.value.criteria)
}
const retry = (g) => fetchSection(data.value.groups.find((x) => x.id === g.id), data.value.criteria)

function matches(issue, q) {
  const f = issue.fields
  return [issue.key, f.summary, f.epic?.summary, f.assignee?.displayName, ...(f.labels || [])]
    .some((s) => s?.toLowerCase().includes(q))
}

const groups = computed(() => {
  if (!data.value) return []
  const q = query.value.trim().toLowerCase()
  const pf = data.value.points
  return data.value.groups.map((g) => {
    if (!g.issues) return g
    const issues = q ? g.issues.filter((i) => matches(i, q)) : g.issues
    const sums = { new: 0, indeterminate: 0, done: 0 }
    for (const i of issues) {
      // Subtasks: parents carry the points. Context parents: not this filter's work.
      if (i.fields.issuetype?.subtask || i.context) continue
      const cat = i.fields.status?.statusCategory?.key
      if (cat in sums) sums[cat] += i.fields[pf] || 0
    }
    return { ...g, issues, sums }
  })
})

// Summary widths for the loading rows, so they don't look like one repeated block.
const SKELETON = ['72%', '55%', '84%', '46%']

const fmtPoints = (n) => +Number(n).toFixed(1)
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
</script>

<template>
  <div class="backlog">
    <div class="backlog-bar">
      <input v-model="query" class="backlog-search" placeholder="Search backlog" spellcheck="false" />
      <div v-if="people.length" class="people-filter">
        <button v-for="u in people.slice(0, SHOWN)" :key="u.accountId" class="person-toggle tip"
          :class="{ on: assignees.includes(u.accountId) }" :aria-label="u.displayName"
          :data-tip="u.displayName"
          @click="toggleAssignee(u.accountId)">
          <img :src="u.avatarUrls['24x24']" alt="" />
        </button>
        <div v-if="people.length > SHOWN" class="menu">
          <button class="person-more" :class="{ on: morePicked }" @click="toggleMenu('people')">
            +{{ people.length - SHOWN }}
          </button>
          <ul v-if="menuOpen === 'people'" class="menu-list">
            <li v-for="u in people.slice(SHOWN)" :key="u.accountId">
              <label class="menu-check">
                <input type="checkbox" :checked="assignees.includes(u.accountId)"
                  @change="toggleAssignee(u.accountId)" />
                <img class="avatar" :src="u.avatarUrls['24x24']" alt="" />
                {{ u.displayName }}
              </label>
            </li>
          </ul>
        </div>
      </div>
      <div class="menu">
        <button class="filter-btn" :class="{ on: picked.length }" @click="toggleMenu('criteria')">
          Completion criteria
          <span v-if="picked.length" class="filter-count">{{ picked.length }}</span>
          <Icon name="down" :size="12" />
        </button>
        <ul v-if="menuOpen === 'criteria'" class="menu-list">
          <li v-if="optionsFailed" class="muted">Couldn't load the options</li>
          <li v-else-if="!options" class="muted">Loading…</li>
          <li v-for="o in options && [...options, null]" :key="o ?? ''">
            <label class="menu-check">
              <input type="checkbox" :checked="picked.includes(o)" @change="togglePick(o)" />
              {{ o ?? 'None' }}
            </label>
          </li>
        </ul>
      </div>
      <button v-if="assignees.length || picked.length" class="clear-filter" @click="clearFilters">
        Clear filters
      </button>
    </div>
    <div v-if="error" class="error">{{ error }} <button @click="reload(false)">Retry</button></div>
    <div v-else-if="!data" class="empty">Loading backlog…</div>

    <section v-for="g in groups" :key="g.id" class="sprint">
      <div class="sprint-head" @click="toggle(g)">
        <span class="chev" :class="{ open: !isCollapsed(g) }"><Icon name="chevron" :size="14" /></span>
        <strong>{{ g.name }}</strong>
        <span v-if="g.startDate" class="muted">{{ day(g.startDate) }} – {{ day(g.endDate) }}</span>
        <span v-if="g.issues" class="muted">({{ g.issues.length }} work items)</span>
        <span v-if="g.state === 'active'" class="chip">Active</span>
        <span v-if="g.sums" class="sums">
          <span class="sum sum-new" title="To do">{{ fmtPoints(g.sums.new) }}</span>
          <span class="sum sum-progress" title="In progress">{{ fmtPoints(g.sums.indeterminate) }}</span>
          <span class="sum sum-done" title="Done">{{ fmtPoints(g.sums.done) }}</span>
        </span>
      </div>

      <Transition name="expand">
      <div v-if="!isCollapsed(g)" class="sprint-body">
      <div class="sprint-inner">
        <div v-if="g.error" class="error small">{{ g.error }} <button @click.stop="retry(g)">Retry</button></div>
        <template v-else-if="!g.issues">
          <div v-for="w in SKELETON" :key="w" class="brow skel-row" aria-hidden="true">
            <span /><span class="skel" /><span class="skel" />
            <span class="skel" :style="{ width: w }" /><span class="skel" />
            <span class="skel" /><span /><span class="skel" /><span class="skel" />
            <span class="skel round" />
          </div>
        </template>
        <div v-else-if="!g.issues.length" class="empty small">No work items</div>
        <template v-for="i in g.issues" :key="i.id">
          <a class="brow" :class="{ flagged: i.fields.flagged, nested: i.fields.issuetype?.subtask }"
            :href="issueUrl(i.key)">
            <button
              v-if="i.fields.subtasks?.length"
              class="chev"
              :class="{ open: openSubtasks[i.id] }"
              :title="`${i.fields.subtasks.length} subtasks`"
              @click.prevent="openSubtasks[i.id] = !openSubtasks[i.id]"
            ><Icon name="chevron" :size="14" /></button>
            <span v-else />
            <img class="icon" :src="assetUrl(i.fields.issuetype?.iconUrl)" :title="i.fields.issuetype?.name" alt="" />
            <span class="key">{{ i.key }}</span>
            <span class="summary">{{ i.fields.summary }}</span>
            <span>
              <span v-if="i.fields.epic" class="epic" :title="i.fields.epic.summary">
                <span class="epic-dot" :style="{ background: EPIC_COLORS[i.fields.epic.color?.key] }" />
                {{ i.fields.epic.summary || i.fields.epic.name }}
              </span>
            </span>
            <span class="lozenge" :class="statusClass(i.fields.status)">{{ i.fields.status?.name }}</span>
            <span class="flag" :title="i.fields.flagged ? 'Flagged' : ''">{{ i.fields.flagged ? '⚑' : '' }}</span>
            <span class="points">{{ i.fields[data.points] ?? '' }}</span>
            <img v-if="i.fields.priority" class="icon" :src="assetUrl(i.fields.priority.iconUrl)" :title="i.fields.priority.name" alt="" />
            <span v-else />
            <span v-if="i.fields.assignee" class="tip tip-left" :data-tip="i.fields.assignee.displayName">
              <img class="avatar" :src="i.fields.assignee.avatarUrls['24x24']" alt="" />
            </span>
            <span v-else class="avatar none tip tip-left" data-tip="Unassigned" />
            <span class="brow-meta">
              <span v-if="i.fields.issuetype?.subtask">Subtask of {{ i.fields.parent?.key }}</span>
              <span v-else>{{ i.comps || 'None' }}</span>
              <template v-if="i.fields.labels?.length">
                <span class="muted">•</span>
                <span v-for="l in i.fields.labels" :key="l" class="chip">{{ l }}</span>
              </template>
              <template v-if="i.criteria">
                <span class="muted">•</span>
                <span>{{ i.criteria }}</span>
              </template>
            </span>
          </a>
          <template v-if="openSubtasks[i.id]">
            <a v-for="s in i.fields.subtasks" :key="s.id" class="brow sub" :href="issueUrl(s.key)">
              <span />
              <img class="icon" :src="assetUrl(s.fields.issuetype?.iconUrl)" alt="" />
              <span class="key">{{ s.key }}</span>
              <span class="summary">{{ s.fields.summary }}</span>
              <span />
              <span class="lozenge" :class="statusClass(s.fields.status)">{{ s.fields.status?.name }}</span>
            </a>
          </template>
        </template>
      </div>
      </div>
      </Transition>
    </section>
  </div>
</template>
