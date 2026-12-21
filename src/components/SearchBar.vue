<script setup>
import { computed, ref } from 'vue'
import { quickSearch, statusClass } from '../jira.js'
import { assetUrl, keyLabel, mod, parseInput } from '../links.js'
import Icon from './Icon.vue'

// The toolbar's search box, like Jira's: recent issues when empty, matching issues while typing.
// Arrow keys pick a row; Enter opens it, or with nothing picked the full results (an issue key,
// Jira link or JQL works too). ⌘Enter opens in a new tab. Emits open(route, newTab).
const emit = defineEmits(['open'])
const input = ref(null)
const text = ref('')
const focused = ref(false)
const issues = ref([])
const loading = ref(false)
const active = ref(-1) // picked row: an issue's index, issues.length for the last row, -1 none

const route = computed(() => parseInput(text.value))
const allLabel = computed(() => {
  const r = route.value
  if (!r) return ''
  if (r.view === 'issue') return `Open ${r.key}`
  if (r.text) return `View all results for “${r.text}”`
  return 'Search with this JQL'
})

// Suggestions only for plain text (or an empty box); the newest request wins.
let timer
let seq = 0
function suggest() {
  clearTimeout(timer)
  active.value = -1
  const id = ++seq
  const t = text.value.trim()
  if (t && !route.value?.text) {
    issues.value = []
    loading.value = false
    return
  }
  loading.value = true
  timer = setTimeout(async () => {
    try {
      const found = await quickSearch(t)
      if (id === seq) issues.value = found
    } catch {
      if (id === seq) issues.value = []
    } finally {
      if (id === seq) loading.value = false
    }
  }, t ? 200 : 0)
}

function move(d) {
  const last = issues.value.length - (allLabel.value ? 0 : 1)
  if (last < 0) return
  active.value = active.value + d < 0 ? last : active.value + d > last ? 0 : active.value + d
}

function open(r, e) {
  if (!r) return
  emit('open', r, mod(e))
  text.value = ''
  input.value.blur()
}
const openIssue = (i, e) => open({ view: 'issue', key: i.key }, e)
function onEnter(e) {
  const i = issues.value[active.value]
  if (i) openIssue(i, e)
  else open(route.value, e)
}

function onBlur() {
  focused.value = false
  clearTimeout(timer)
  seq++
}
defineExpose({ focus: () => input.value.focus() })
</script>

<template>
  <!-- While it has focus, the box widens and the rest of the window dims. -->
  <Teleport to="body">
    <Transition name="fade"><div v-if="focused" class="search-dim" /></Transition>
  </Teleport>
  <div class="search-bar" :class="{ focused }">
    <div class="search-clip">
      <input ref="input" v-model="text" :placeholder="`Search (${keyLabel('⌘K')})`" spellcheck="false"
        @focus="focused = true; input.select(); suggest()"
        @mousedown="!focused && ($event.preventDefault(), input.focus())" @blur="onBlur" @input="suggest"
        @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)"
        @keydown.enter.prevent="onEnter" @keydown.esc="input.blur()" />
      <!-- mousedown.prevent keeps the box focused. -->
      <button v-if="focused && text" class="search-clear" title="Clear" @mousedown.prevent
        @click="text = ''; suggest()"><Icon name="close" :size="14" /></button>
    </div>
    <!-- mousedown.prevent: keeps the box focused, so a click on a row lands. -->
    <ul v-if="focused && (issues.length || loading || allLabel)" class="menu-list qs-list"
      @mousedown.prevent>
      <li v-if="issues.length || loading" class="qs-head">{{ text.trim() ? 'Work items' : 'Recent' }}</li>
      <li v-for="(i, n) in issues" :key="i.id">
        <button class="qs-row" :class="{ on: n === active }" @mouseenter="active = n" @click="openIssue(i, $event)">
          <img class="icon" :src="assetUrl(i.fields.issuetype?.iconUrl)" alt="" />
          <span class="key">{{ i.key }}</span>
          <span class="summary">{{ i.fields.summary }}</span>
          <span class="lozenge" :class="statusClass(i.fields.status)">{{ i.fields.status?.name }}</span>
        </button>
      </li>
      <li v-if="loading && !issues.length" class="muted">Searching…</li>
      <li v-if="allLabel" class="qs-all">
        <button :class="{ on: active === issues.length }" @mouseenter="active = issues.length"
          @click="open(route, $event)">{{ allLabel }}</button>
      </li>
    </ul>
  </div>
</template>
