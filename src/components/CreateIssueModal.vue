<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { createFields, createIssue, createTypes, getIssueAll, linkClone, recentProjects } from '../jira.js'
import { cloneFields, createRows, nextPart, textareasAsAdf } from '../fields.js'
import { fromAdf, isEmptyAdf } from '../adf.js'
import { assetUrl, keyLabel, mod } from '../links.js'
import FieldEditor from './FieldEditor.vue'
import Modal from './Modal.vue'
import RichEditor from './RichEditor.vue'

// Jira's "Create" dialog. project: the key to start in (else the last one used). cloneOf: an issue
// key to copy instead, like Jira's Clone. Emits created(key) once Jira has made the issue.
const props = defineProps({ project: String, cloneOf: String })
const emit = defineEmits(['created', 'close'])
const summaryEl = ref(null)

const projects = ref([])
const types = ref([])
const meta = ref([])
const project = ref(props.project || localStorage.getItem('create-project') || '')
const typeId = ref('')
const summary = ref('')
const descEl = ref(null)
const values = ref({}) // field id → value sent to Jira
const picked = ref({}) // field id → what the editor picked: options, or the typed text
const editing = ref(null)
const source = ref(null) // the issue being cloned, with every field
let copied = false
// A clone's description that the editor can't hold (images, panels…) goes to Jira untouched.
const descKept = ref(false)
const busy = ref(false)
const error = ref('')

const rows = computed(() => createRows(meta.value))
// Project and work type as picker rows, in the shape the field editor reads options in.
const projectOpts = computed(() => projects.value.map((p) => ({
  id: p.key, name: `${p.name} (${p.key})`, iconUrl: p.avatarUrls?.['24x24'],
})))
const typeOpts = computed(() => types.value.map((t) => ({ id: t.id, name: t.name, iconUrl: t.iconUrl })))
const top = computed(() => [
  { id: 'project', name: 'Project', options: projectOpts.value, value: project.value },
  { id: 'issuetype', name: 'Work type', options: typeOpts.value, value: typeId.value },
].map((r) => ({
  ...r,
  meta: { required: true, allowedValues: r.options },
  current: r.options.find((o) => o.id === r.value),
})))
const needs = (f) => f.required && !f.hasDefaultValue
const descRequired = computed(() => meta.value.some((f) => f.fieldId === 'description' && f.required))
const canCreate = computed(() => project.value && typeId.value && summary.value.trim() && !busy.value
  && (!props.cloneOf || source.value)
  && (!descRequired.value || descKept.value || descEl.value?.empty === false)
  // A required field with no editor here doesn't block: Jira's error names it.
  && rows.value.every((r) => !r.kind || !needs(r.meta) || values.value[r.id] != null))

// Copied fields the dialog has no row for still go to Jira.
const hiddenCopies = computed(() => {
  const shown = new Set(rows.value.map((r) => r.id))
  return Object.keys(values.value).filter((id) => !shown.has(id)).length
})

const shownText = (id) => {
  const p = picked.value[id]
  return Array.isArray(p) ? p.map((o) => o.label).join(', ') : p
}
// Back into the editor in the shape it reads Jira values in, so a second edit starts from it.
const editorValue = (id) => {
  const p = picked.value[id]
  if (Array.isArray(p)) return p.map((o) => ({ id: o.id, name: o.label, iconUrl: o.icon }))
  const v = values.value[id]
  return v?.type === 'doc' ? '' : v // copied rich text starts over as plain text
}

function onSave(payload, choice) {
  const [[id, v]] = Object.entries(payload.fields)
  editing.value = null
  if (id === 'project') return v && (project.value = v.id)
  if (id === 'issuetype') return v && (typeId.value = v.id)
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) {
    delete values.value[id]
    delete picked.value[id]
  } else {
    values.value[id] = v
    picked.value[id] = choice
  }
}

// Each load drops the result of an older one that finishes late (a quick project switch).
let seq = 0
async function load(fn) {
  const mine = ++seq
  error.value = ''
  try {
    await fn(() => mine === seq)
  } catch (e) {
    if (mine === seq) error.value = String(e)
  }
}

watch(project, (p) => p && load(async (fresh) => {
  const ts = await createTypes(p)
  if (!fresh()) return
  types.value = ts
  const last = localStorage.getItem('create-type')
  const pick = ts.find((t) => t.id === source.value?.fields.issuetype.id) || ts.find((t) => t.name === last) || ts.find((t) => t.name === 'Task') || ts.find((t) => !t.subtask)
  typeId.value = pick?.id || ''
}), { immediate: true })

watch([project, typeId], ([p, t]) => p && t && load(async (fresh) => {
  const fs = await createFields(p, t)
  if (!fresh()) return
  meta.value = fs
  if (source.value && !copied && t === source.value.fields.issuetype.id) {
    ({ values: values.value, picked: picked.value } = cloneFields(fs, source.value.fields))
    copied = true
  }
  // Like Jira, values carry over to the new work type where it has the same field.
  const ids = new Set(fs.map((f) => f.fieldId))
  for (const id of Object.keys(values.value)) if (!ids.has(id)) onSave({ fields: { [id]: null } })
}))

async function create() {
  if (!canCreate.value) return
  busy.value = true
  error.value = ''
  try {
    const fields = {
      ...values.value,
      project: { key: project.value },
      issuetype: { id: typeId.value },
      summary: summary.value.trim(),
    }
    const src = source.value
    const adf = descKept.value ? src.fields.description : descEl.value.adf()
    if (!isEmptyAdf(adf)) fields.description = adf
    const { key } = await createIssue(textareasAsAdf(meta.value, fields))
    if (src) {
      // The copy is made either way; a missing link isn't worth stopping for.
      await linkClone(key, src.key).catch(() => {})
    } else {
      localStorage.setItem('create-project', project.value)
      localStorage.setItem('create-type', types.value.find((t) => t.id === typeId.value)?.name)
    }
    emit('created', key)
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  summaryEl.value.focus()
  if (props.cloneOf) {
    await load(async () => {
      const src = await getIssueAll(props.cloneOf)
      source.value = src
      summary.value = nextPart(src.fields.summary)
      project.value = src.fields.project.key
      const t = src.fields.issuetype.id
      if (types.value.some((x) => x.id === t)) typeId.value = t
      const html = fromAdf(src.fields.description)
      if (html == null) descKept.value = true
      else {
        await nextTick()
        descEl.value.load(html)
      }
    })
  }
  await load(async () => {
    const ps = await recentProjects()
    // The project it opened in stays pickable even if it isn't a recent one.
    if (project.value && !ps.some((p) => p.key === project.value)) ps.unshift({ key: project.value, name: project.value })
    projects.value = ps
    if (!project.value) project.value = ps[0]?.key || ''
  })
})
</script>

<template>
  <Modal :title="cloneOf ? `Clone ${cloneOf}` : 'Create'" class="create-form" @keydown.enter="mod($event) && ($event.preventDefault(), create())" @close="emit('close')">
    <dl>
      <template v-for="row in top" :key="row.id">
        <dt>{{ row.name }} <span class="req">*</span></dt>
        <dd v-if="editing === row.id">
          <FieldEditor :id="row.id" kind="pick" :meta="row.meta" :value="row.current"
            @save="onSave" @cancel="editing = null" />
        </dd>
        <dd v-else class="editable" @click="editing = row.id">
          <span v-if="row.current" class="person">
            <img v-if="row.current.iconUrl" :src="assetUrl(row.current.iconUrl)" alt="" />{{ row.current.name }}
          </span>
          <span v-else class="muted">{{ row.options.length ? 'None' : 'Loading…' }}</span>
        </dd>
      </template>
    </dl>

    <label class="create-field">
      <span>Summary <span class="req">*</span></span>
      <input ref="summaryEl" v-model="summary" spellcheck="false" @keydown.enter.prevent="create" />
    </label>
    <div class="create-field">
      <span>Description <span v-if="descRequired" class="req">*</span></span>
      <span v-if="descKept" class="muted">Copied from {{ cloneOf }} (images or panels: edit it after cloning)</span>
      <RichEditor v-else ref="descEl" :placeholder="cloneOf && !source ? 'Loading…' : 'Add a description…'"
        @submit="create" />
    </div>

    <dl v-if="rows.length">
      <template v-for="row in rows" :key="row.id">
        <dt>{{ row.name }} <span v-if="needs(row.meta)" class="req">*</span></dt>
        <dd v-if="editing === row.id">
          <FieldEditor :id="row.id" :kind="row.kind" :meta="row.meta" :value="editorValue(row.id)"
            @save="onSave" @cancel="editing = null" />
        </dd>
        <dd v-else-if="row.kind" class="editable" @click="editing = row.id">
          <span :class="{ muted: !values[row.id] }">{{ values[row.id] ? shownText(row.id) : 'None' }}</span>
        </dd>
        <dd v-else class="muted">{{ needs(row.meta) ? "Can't be set here yet" : 'Set it after creating' }}</dd>
      </template>
    </dl>

    <p v-if="hiddenCopies" class="muted">
      {{ hiddenCopies }} more field{{ hiddenCopies > 1 ? 's' : '' }} copied from {{ cloneOf }}
    </p>
    <p v-if="error" class="error">{{ error }}</p>
    <template #foot>
      <button class="primary" :disabled="!canCreate" :title="`Create (${keyLabel('⌘↩')})`" @click="create">
        {{ busy ? (cloneOf ? 'Cloning…' : 'Creating…') : (cloneOf ? 'Clone' : 'Create') }}
      </button>
      <button class="ghost" @click="emit('close')">Cancel</button>
    </template>
  </Modal>
</template>
