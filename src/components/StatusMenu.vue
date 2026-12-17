<script setup>
import { ref, watch } from 'vue'
import { getTransitions, statusClass, useDismiss } from '../jira.js'
import Icon from './Icon.vue'

// A status lozenge that opens the issue's transitions, like Jira's. The parent runs the picked
// transition and reloads. `compact` is the small lozenge used in lists.
const props = defineProps({ issueKey: String, status: Object, disabled: Boolean, compact: Boolean })
const emit = defineEmits(['pick', 'error'])
const root = ref(null)
const transitions = ref(null)

// Fetched when the pointer reaches the button, so the menu usually opens at once. Kept until
// the status changes (a reload brings a new status object).
let nextSteps = null
watch(() => props.status, () => (nextSteps = null))
const load = () => (nextSteps ??= getTransitions(props.issueKey).catch((e) => {
  nextSteps = null
  throw e
}))
async function toggle() {
  if (transitions.value) return (transitions.value = null)
  try {
    transitions.value = await load()
  } catch (e) {
    emit('error', String(e))
  }
}
function pick(t) {
  transitions.value = null
  emit('pick', t)
}

useDismiss(() => transitions.value, (t) => root.value?.contains(t), () => (transitions.value = null))
</script>

<template>
  <!-- .prevent: in a list row the menu sits inside the row's link. -->
  <div ref="root" class="menu" @click.prevent>
    <button class="lozenge status-btn" :class="[statusClass(status), { compact }]" :disabled="disabled"
      @mouseenter="load().catch(() => {})" @click="toggle">
      {{ status?.name }}
      <Icon name="down" :size="compact ? 12 : 14" />
    </button>
    <!-- Like Jira's: transition name, then an arrow to the status it lands on. -->
    <ul v-if="transitions" class="menu-list transitions" :class="{ right: compact }">
      <li v-if="!transitions.length" class="muted">No transitions</li>
      <li v-for="t in transitions" :key="t.id">
        <button @click="pick(t)">
          <span class="t-name">{{ t.name }}</span>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
            stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2.5 8h11M9.5 4l4 4-4 4" />
          </svg>
          <span class="lozenge plain" :class="statusClass(t.to)">{{ t.to.name }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>
