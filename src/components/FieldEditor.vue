<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { boardSprints, collaborators, searchUsers } from '../jira.js'
import { assetUrl } from '../links.js'
import { jiraDateTime, localInput, toOpt } from '../fields.js'
import DateTimePicker from './DateTimePicker.vue'
import Icon from './Icon.vue'

// One inline editor for any sidebar field. Emits `save` with the body for PUT /rest/api/2/issue,
// plus what was picked (the options, or the typed text) for showing it before it's saved.
const props = defineProps({
  id: String, kind: String, meta: Object, value: null, issueKey: String, timetracking: Object,
})
const emit = defineEmits(['save', 'cancel'])
const root = ref(null)

const isPicker = ['user', 'users', 'pick', 'picks', 'sprint'].includes(props.kind)
const multi = props.kind === 'users' || props.kind === 'picks'
const isUser = props.kind === 'user' || props.kind === 'users'

// Picker state
const query = ref('')
const source = ref([])
const loading = ref(false)
const v = props.value
const current = props.kind === 'sprint'
  ? (v || []).filter((s) => s.state !== 'closed')
  : [].concat(v ?? [])
const selected = ref(isPicker ? current.map(toOpt) : [])
const isSel = (o) => selected.value.some((s) => s.id === o.id)
const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  const list = isUser || !q ? source.value : source.value.filter((o) => o.label?.toLowerCase().includes(q))
  return list.slice(0, 100)
})
const hint = computed(() => (isUser && !query.value.trim() ? 'Type to search people' : 'No matches'))

let timer
// People you work with come first (by shared issues), then whoever else Jira finds.
async function searchPeople() {
  const q = query.value.trim()
  const assignable = props.id === 'assignee' && props.issueKey
  loading.value = true
  try {
    const [team, found] = await Promise.all([
      collaborators().catch(() => []),
      q || assignable ? searchUsers(q, assignable) : [],
    ])
    const words = q.toLowerCase().split(/\s+/)
    const top = team.filter((u) => words.every((w) => u.displayName.toLowerCase().includes(w)))
    const ids = new Set(top.map((u) => u.accountId))
    source.value = [...top, ...found.filter((u) => !ids.has(u.accountId))].map(toOpt)
  } finally {
    loading.value = false
  }
}
if (isUser) watch(query, () => {
  clearTimeout(timer)
  timer = setTimeout(searchPeople, 200)
})

function payload(list) {
  const id = props.id
  const one = list[0]
  switch (props.kind) {
    case 'user': return { fields: { [id]: one ? { accountId: one.id } : null } }
    case 'users': return { fields: { [id]: list.map((o) => ({ accountId: o.id })) } }
    case 'pick': return { fields: { [id]: one ? { id: one.id } : null } }
    case 'picks': return { fields: { [id]: list.map((o) => ({ id: o.id })) } }
    case 'sprint': return { fields: { [id]: one ? Number(one.id) : null } }
  }
}

function choose(o) {
  if (!multi) return emit('save', payload(o ? [o] : []), o ? [o] : [])
  selected.value = isSel(o) ? selected.value.filter((s) => s.id !== o.id) : [...selected.value, o]
}

function onEnter() {
  if (multi) emit('save', payload(selected.value), selected.value)
  else if (shown.value[0]) choose(shown.value[0])
}

// Text-like state
function initialText() {
  const tt = props.timetracking || {}
  switch (props.kind) {
    case 'number': return v ?? ''
    case 'datetime': return v ? localInput(v) : ''
    case 'strings': return (v || []).join(', ')
    case 'parent': return v?.key || ''
    case 'estimate': return tt.originalEstimate || ''
    default: return v || ''
  }
}
const text = ref(initialText())
const isDate = props.kind === 'date' || props.kind === 'datetime'
const picker = ref(null)
const inputType = props.kind === 'number' ? 'number' : 'text'
const placeholder = {
  strings: 'one, two, three', parent: 'ULP-123', estimate: 'e.g. 2d 4h',
}[props.kind] || ''

function saveText() {
  const t = String(text.value).trim()
  const id = props.id
  const save = (body) => emit('save', body, t)
  switch (props.kind) {
    case 'number': return save({ fields: { [id]: t === '' ? null : Number(t) } })
    case 'datetime': return save({ fields: { [id]: t ? jiraDateTime(t) : null } })
    case 'strings': return save({ fields: { [id]: t.split(/[\s,]+/).filter(Boolean) } })
    case 'parent': return save({ fields: { parent: t ? { key: t.toUpperCase() } : null } })
    case 'estimate': return save({ update: { timetracking: [{ edit: { originalEstimate: t } }] } })
    default: return save({ fields: { [id]: t || null } })
  }
}

// The date picker's panel sits on <body>, outside this editor, but counts as inside.
const outside = (e) => root.value && !root.value.contains(e.target) && !e.target.closest('.dt-pop')
  && emit('cancel')
function clearDate() {
  text.value = ''
  saveText()
}
onMounted(async () => {
  document.addEventListener('mousedown', outside)
  root.value.querySelector('input')?.focus()
  picker.value?.toggle()
  if (props.kind === 'pick' || props.kind === 'picks') source.value = props.meta.allowedValues.map(toOpt)
  if (props.kind === 'sprint') source.value = (await boardSprints()).map(toOpt)
  if (isUser) searchPeople()
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', outside)
  clearTimeout(timer)
})
</script>

<template>
  <div ref="root" class="editor" @keydown.esc.stop="emit('cancel')">
    <template v-if="isPicker">
      <div v-if="multi && selected.length" class="picked">
        <span v-for="s in selected" :key="s.id" class="chip">
          {{ s.label }}<button title="Remove" @click="choose(s)"><Icon name="close" :size="10" /></button>
        </span>
      </div>
      <input v-model="query" :placeholder="isUser ? 'Search people' : 'Filter'" spellcheck="false"
        @keydown.enter.prevent="onEnter" />
      <ul class="pick-list">
        <li v-if="!multi && !meta?.required">
          <button class="muted" @click="choose(null)">None</button>
        </li>
        <li v-for="o in shown" :key="o.id">
          <button :class="{ on: isSel(o) }" @click="choose(o)">
            <img v-if="o.icon" :src="assetUrl(o.icon)" alt="" />
            <span>{{ o.label }}</span>
            <span v-if="isSel(o)" class="check">✓</span>
          </button>
        </li>
        <li v-if="loading" class="muted">Searching…</li>
        <li v-else-if="!shown.length" class="muted">{{ hint }}</li>
      </ul>
      <div v-if="multi" class="editor-btns">
        <button class="primary" @click="emit('save', payload(selected), selected)">Save</button>
        <button @click="emit('cancel')">Cancel</button>
      </div>
    </template>
    <template v-else>
      <DateTimePicker v-if="isDate" ref="picker" v-model="text" :time="kind === 'datetime'" />
      <input v-else v-model="text" :type="inputType" step="any" :placeholder="placeholder"
        spellcheck="false" @keydown.enter.prevent="saveText" />
      <div class="editor-btns">
        <button class="primary" @click="saveText">Save</button>
        <button v-if="isDate && text && !meta?.required" @click="clearDate">Clear</button>
        <button @click="emit('cancel')">Cancel</button>
      </div>
    </template>
  </div>
</template>
