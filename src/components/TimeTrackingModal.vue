<script setup>
import { computed, onMounted, ref } from 'vue'
import { formatDuration, jiraDateTime, parseDuration, startBefore, ttPercent } from '../fields.js'
import DateTimePicker from './DateTimePicker.vue'
import Modal from './Modal.vue'

// Jira's "Time tracking" dialog: log time spent and set the time remaining.
// Emits save({ spent, remaining, started }) with Jira-format strings (null when left empty).
const props = defineProps({ tt: Object, done: Boolean })
const emit = defineEmits(['save', 'close'])
const spentEl = ref(null)

const tt = props.tt || {}
const startRemaining = tt.remainingEstimateSeconds ?? tt.originalEstimateSeconds ?? 0
const startText = startRemaining ? formatDuration(startRemaining) : ''
const spent = ref('')
const remaining = ref(startText)
const touched = ref(false)
// When the logged work started; Jira asks for it once time spent is filled in. Until picked by
// hand it follows time spent back from now (2h at 05:26 → 03:26).
const started = ref(startBefore(Date.now(), 0))
const startedTouched = ref(false)

const parse = (t) => (t.trim() ? parseDuration(t) : 0) // null = not a valid duration
const spentSec = computed(() => parse(spent.value))
const remainingSec = computed(() => parse(remaining.value))

// Like Jira: time spent comes off the remaining time, until remaining is typed in by hand.
function onSpent() {
  if (spentSec.value == null) return
  if (!startedTouched.value) started.value = startBefore(Date.now(), spentSec.value)
  if (touched.value || !startRemaining) return
  remaining.value = formatDuration(Math.max(0, startRemaining - spentSec.value))
}

const logged = computed(() => (tt.timeSpentSeconds || 0) + (spentSec.value || 0))
const pct = computed(() => ttPercent(logged.value, remainingSec.value || 0, tt.originalEstimateSeconds))
const canSave = computed(() =>
  spentSec.value != null && remainingSec.value != null
  && (spentSec.value > 0 || remaining.value.trim() !== startText)
  && (!spentSec.value || started.value))

function save() {
  if (!canSave.value) return
  emit('save', {
    spent: spentSec.value ? formatDuration(spentSec.value) : null,
    remaining: remaining.value.trim() ? formatDuration(remainingSec.value) : null,
    started: spentSec.value ? jiraDateTime(started.value) : null,
  })
}

onMounted(() => spentEl.value.focus())
</script>

<template>
  <Modal title="Time tracking" @close="emit('close')">
    <div class="tt-bar" :class="{ done }"><span :style="{ width: pct + '%' }" /></div>
    <div class="tt-legend">
      <span>{{ logged ? `${formatDuration(logged)} logged` : 'No time logged' }}</span>
      <span v-if="remainingSec">{{ formatDuration(remainingSec) }} remaining</span>
    </div>
    <p v-if="tt.originalEstimate">
      The original estimate for this work item was <span class="chip">{{ tt.originalEstimate }}</span>.
    </p>

    <div class="field-pair">
      <label>
        Time spent
        <input ref="spentEl" v-model="spent" :class="{ bad: spentSec == null }" spellcheck="false"
          @input="onSpent" @keydown.enter.prevent="save" />
      </label>
      <label>
        Time remaining
        <input v-model="remaining" :class="{ bad: remainingSec == null }" spellcheck="false"
          @input="touched = true" @keydown.enter.prevent="save" />
      </label>
    </div>

    <div class="tt-help">
      Use the format: 2w 4d 6h 45m
      <ul>
        <li>w = weeks</li>
        <li>d = days</li>
        <li>h = hours</li>
        <li>m = minutes</li>
      </ul>
    </div>

    <div v-if="spentSec" class="tt-started">
      <span>Date started <span class="req">*</span></span>
      <DateTimePicker v-model="started" @update:model-value="startedTouched = true" />
    </div>

    <template #foot>
      <button class="primary" :disabled="!canSave" @click="save">Save</button>
      <button class="ghost" @click="emit('close')">Cancel</button>
    </template>
  </Modal>
</template>
