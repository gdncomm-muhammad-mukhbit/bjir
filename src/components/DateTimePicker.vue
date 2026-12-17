<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useDismiss } from '../jira.js'
import { monthGrid, pad, shortDate } from '../fields.js'
import Icon from './Icon.vue'

// A date (and time) field with its own calendar and hour/minute lists, since the web view's
// date popup is tiny and has no time picker. v-model is local "YYYY-MM-DDTHH:mm", or
// "YYYY-MM-DD" with :time="false"; '' when empty.
// The panel is put on <body> at fixed coordinates, so scrolling boxes (the issue sidebar) don't
// cut it off; it closes when anything else scrolls.
const model = defineModel({ type: String })
const props = defineProps({ time: { type: Boolean, default: true } })
const field = ref(null)
const pop = ref(null)
const open = ref(false)
const place = ref({})
const view = ref({ y: 0, m: 0 }) // the month on show

const parts = computed(() => {
  const [, y, m, d, h = 0, min = 0] = /^(\d+)-(\d+)-(\d+)(?:T(\d+):(\d+))?/.exec(model.value || '') || []
  return y ? { y: +y, m: m - 1, d: +d, h: +h, min: +min } : null
})
const now = new Date()
const set = (p) => {
  const base = parts.value || { y: now.getFullYear(), m: now.getMonth(), d: now.getDate(), h: 0, min: 0 }
  const v = { ...base, ...p }
  const day = `${v.y}-${pad(v.m + 1)}-${pad(v.d)}`
  model.value = props.time ? `${day}T${pad(v.h)}:${pad(v.min)}` : day
}

const label = computed(() => {
  const p = parts.value
  if (!p) return 'None'
  const day = shortDate(new Date(p.y, p.m, p.d))
  return props.time ? `${day}, ${pad(p.h)}:${pad(p.min)}` : day
})

const days = computed(() => monthGrid(view.value.y, view.value.m))
const title = computed(() =>
  new Date(view.value.y, view.value.m).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }))
const isToday = (c) => c.y === now.getFullYear() && c.m === now.getMonth() && c.d === now.getDate()
const isPicked = (c) => parts.value && c.y === parts.value.y && c.m === parts.value.m && c.d === parts.value.d
function shiftMonth(n) {
  const d = new Date(view.value.y, view.value.m + n)
  view.value = { y: d.getFullYear(), m: d.getMonth() }
}

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const MINUTES = Array.from({ length: 60 }, (_, i) => i)

// Opens below the field, or above it when there's no room; kept inside the window.
async function toggle() {
  if (open.value) return (open.value = false)
  const p = parts.value || { y: now.getFullYear(), m: now.getMonth() }
  view.value = { y: p.y, m: p.m }
  place.value = { visibility: 'hidden' }
  open.value = true
  await nextTick()
  const r = field.value.getBoundingClientRect()
  const { width, height } = pop.value.getBoundingClientRect()
  const below = r.bottom + 4 + height <= innerHeight - 8
  place.value = {
    top: `${below ? r.bottom + 4 : Math.max(8, r.top - 4 - height)}px`,
    left: `${Math.max(8, Math.min(r.left, innerWidth - width - 8))}px`,
  }
  // The picked hour and minute start in the middle of their lists.
  for (const el of pop.value.querySelectorAll('.dt-col .on')) {
    el.parentElement.scrollTop = el.offsetTop - (el.parentElement.clientHeight - el.offsetHeight) / 2
  }
}
defineExpose({ toggle })

const inside = (t) => field.value?.contains(t) || pop.value?.contains(t)
const close = () => (open.value = false)
useDismiss(() => open.value, inside, close)
const onScroll = (e) => inside(e.target) || close()
watch(open, (on) => (on ? addEventListener : removeEventListener)('scroll', onScroll, true))
onBeforeUnmount(() => removeEventListener('scroll', onScroll, true))
</script>

<template>
  <button ref="field" type="button" class="dt-field" :class="{ open, empty: !parts }" @click="toggle">
    {{ label }}
  </button>
  <Teleport to="body">
    <div v-if="open" ref="pop" class="dt-pop" :style="place">
      <div class="dt-cal">
        <div class="dt-head">
          <button type="button" title="Previous month" @click="shiftMonth(-1)"><Icon name="back" :size="14" /></button>
          <strong>{{ title }}</strong>
          <button type="button" title="Next month" @click="shiftMonth(1)"><Icon name="chevron" :size="14" /></button>
        </div>
        <div class="dt-grid">
          <span v-for="w in ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']" :key="w" class="dt-wd">{{ w }}</span>
          <button v-for="c in days" :key="`${c.m}-${c.d}`" type="button" class="dt-day"
            :class="{ out: c.out, today: isToday(c), on: isPicked(c) }" @click="set({ y: c.y, m: c.m, d: c.d })">
            {{ c.d }}
          </button>
        </div>
      </div>
      <template v-if="time">
        <div class="dt-col" title="Hour">
          <button v-for="h in HOURS" :key="h" type="button" :class="{ on: parts?.h === h }"
            @click="set({ h })">{{ pad(h) }}</button>
        </div>
        <div class="dt-col" title="Minute">
          <button v-for="n in MINUTES" :key="n" type="button" :class="{ on: parts?.min === n }"
            @click="set({ min: n })">{{ pad(n) }}</button>
        </div>
      </template>
    </div>
  </Teleport>
</template>
