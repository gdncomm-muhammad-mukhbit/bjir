<script setup>
import { ref } from 'vue'
import { searchIssues, useAutoRefresh, ago, fullDate, statusClass } from '../jira.js'
import { assetUrl, issueUrl } from '../links.js'

const props = defineProps({ jql: String, active: Boolean, nonce: Number })

const issues = ref([])
const next = ref(null)
const loading = ref(false)
const error = ref('')

async function load(quiet, more = false) {
  loading.value = !quiet || more
  if (!quiet && !more) issues.value = []
  error.value = ''
  try {
    const r = await searchIssues(props.jql, more ? next.value : undefined)
    issues.value = more ? [...issues.value, ...r.issues] : r.issues
    next.value = r.isLast ? null : r.nextPageToken
  } catch (e) {
    error.value = String(e)
  } finally {
    loading.value = false
  }
}

const reload = useAutoRefresh(props, load)

// Summary widths for the loading rows, so they don't look like one repeated block.
const SKELETON = ['72%', '55%', '84%', '46%']
</script>

<template>
  <div class="search">
    <div class="search-jql" title="This page's JQL">{{ jql }}</div>
    <div v-if="error" class="error">
      {{ error }} <button @click="reload(false)">Retry</button>
    </div>
    <div v-if="!loading && !error && !issues.length" class="empty">No issues match.</div>
    <div class="rows">
      <a v-for="i in issues" :key="i.id" class="row" :href="issueUrl(i.key)">
        <img
          class="icon"
          :src="assetUrl(i.fields.issuetype?.iconUrl)"
          :title="i.fields.issuetype?.name"
          alt=""
        />
        <span class="key">{{ i.key }}</span>
        <span class="summary">{{ i.fields.summary }}</span>
        <span class="lozenge" :class="statusClass(i.fields.status)">
          {{ i.fields.status?.name }}
        </span>
        <span class="person">
          <img v-if="i.fields.assignee" :src="i.fields.assignee.avatarUrls['24x24']" alt="" />
          {{ i.fields.assignee?.displayName || 'Unassigned' }}
        </span>
        <span class="muted" :title="fullDate(i.fields.updated)">{{ ago(i.fields.updated) }}</span>
      </a>
    </div>
    <template v-if="loading && !issues.length">
      <div v-for="w in SKELETON" :key="w" class="row skel-row" aria-hidden="true">
        <span class="skel square" /><span class="skel" /><span class="skel" :style="{ width: w }" />
        <span class="skel pill" /><span class="skel" /><span class="skel" />
      </div>
    </template>
    <div v-else-if="loading" class="empty">Loading…</div>
    <button v-else-if="next" class="more" @click="load(false, true)">Load more</button>
  </div>
</template>
