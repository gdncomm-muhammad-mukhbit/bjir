<script setup>
import { onMounted, ref } from 'vue'
import { ago, fullDate, getChangelog } from '../jira.js'
import { historyRows } from '../fields.js'

// An issue's History (Jira's changelog), newest first, shown in its own drawer.
const props = defineProps({ issueKey: String })
const rows = ref(null)
const error = ref('')

async function load() {
  error.value = ''
  try {
    rows.value = historyRows(await getChangelog(props.issueKey))
  } catch (e) {
    error.value = String(e)
  }
}
onMounted(load)
</script>

<template>
  <div class="history">
    <h2>History <span class="muted">{{ issueKey }}</span></h2>
    <div v-if="error" class="error">{{ error }} <button @click="load">Retry</button></div>
    <p v-else-if="!rows" class="muted">Loading…</p>
    <p v-else-if="!rows.length" class="muted">No changes yet</p>
    <div v-for="h in rows" :key="h.id" class="history-entry">
      <div class="comment-head">
        <img v-if="h.author" :src="h.author.avatarUrls?.['24x24']" alt="" />
        <strong>{{ h.author?.displayName || 'Jira' }}</strong>
        <span class="muted" :title="fullDate(h.created)">{{ ago(h.created) }}</span>
      </div>
      <div v-for="(i, n) in h.items" :key="n" class="history-item">
        <span class="history-field">{{ i.field }}</span>
        <span class="history-val" :class="{ muted: !i.from }">{{ i.from || 'None' }}</span>
        <span class="muted">→</span>
        <span class="history-val" :class="{ muted: !i.to }">{{ i.to || 'None' }}</span>
      </div>
    </div>
  </div>
</template>
