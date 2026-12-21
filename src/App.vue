<script setup>
import { computed, nextTick, onMounted, ref, watchEffect } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { auth, openExternal } from './jira.js'
import { DEFAULT_JQL, assetUrl, isWin, issueKeyFromUrl, keyLabel, mod } from './links.js'
import {
  state, routeOf, activeTab, openTab, navigate, go, closeTab, reopenTab, activateIndex, cycle, moveTab,
} from './tabs.js'
import IssueView from './components/IssueView.vue'
import SearchView from './components/SearchView.vue'
import BacklogView from './components/BacklogView.vue'
import LoginView from './components/LoginView.vue'
import Icon from './components/Icon.vue'
import SearchBar from './components/SearchBar.vue'
import CreateIssueModal from './components/CreateIssueModal.vue'
import HistoryView from './components/HistoryView.vue'
import Drawer from './components/Drawer.vue'
import { tabsWidth } from './resize.js'

// Light or dark: follows macOS until picked with the toolbar switch, then sticks.
const sysDark = matchMedia('(prefers-color-scheme: dark)')
const theme = ref(localStorage.getItem('theme') || (sysDark.matches ? 'dark' : 'light'))
watchEffect(() => (document.documentElement.dataset.theme = theme.value))
sysDark.addEventListener('change', (e) => {
  if (!localStorage.getItem('theme')) theme.value = e.matches ? 'dark' : 'light'
})
// The switch crossfades the whole window (View Transitions); without it, or with reduced
// motion, it just switches.
function toggleTheme() {
  const flip = () => {
    theme.value = theme.value === 'dark' ? 'light' : 'dark'
    localStorage.setItem('theme', theme.value)
  }
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return flip()
  document.startViewTransition(() => {
    flip()
    return nextTick()
  })
}

const searchBar = ref(null)
// The Create dialog, opened in the project of the issue on screen. null: closed.
const createIn = ref(null)
function openCreate() {
  const r = routeOf(current.value)
  createIn.value = r.view === 'issue' ? r.key.split('-')[0] : ''
}
// Clone: the same dialog, filled in from this issue.
const cloneOf = ref('')
function openClone(key) {
  cloneOf.value = key
  createIn.value = key.split('-')[0]
}
function closeCreate() {
  createIn.value = null
  cloneOf.value = ''
}
function onCreated(key) {
  closeCreate()
  openTab({ view: 'issue', key })
}
const keyBox = ref(false)
const keyInput = ref('')
const keyEl = ref(null)
const current = computed(() => activeTab())

const routeText = (r) => ({ issue: r.key, search: r.jql, backlog: 'backlog', new: '' })[r.view]
const routeKey = (tab) => `${tab.pos}:${routeText(routeOf(tab))}`
const tabTitle = (tab) => {
  const r = routeOf(tab)
  if (tab.title) return tab.title
  if (r.view === 'issue') return r.key
  if (r.view === 'backlog') return 'Backlog'
  if (r.view === 'new') return 'New tab'
  return r.jql === DEFAULT_JQL ? 'My open issues' : r.jql
}

// What the search bar picked: in this tab (the backlog tab opens a new one), or a new tab.
const openSearched = (route, newTab) => (newTab ? openTab(route) : navigate(current.value, route))

function focusSearch() {
  nextTick(() => searchBar.value?.focus())
}

function newTab() {
  openTab({ view: 'new' }, { atEnd: true })
  focusSearch()
}

function openKeyBox() {
  keyInput.value = ''
  keyBox.value = true
  nextTick(() => keyEl.value?.focus())
}

function submitKey() {
  const key = keyInput.value.trim().toUpperCase()
  keyBox.value = false
  if (key) openTab({ view: 'issue', key }, { atEnd: true })
}

// On the backlog tab, issues open in a drawer over it (tab.drawer, kept out of back/forward
// history); in other tabs they open as a page.
function openIssue(key, background) {
  if (background) openTab({ view: 'issue', key }, { background: true })
  else if (routeOf(current.value).view === 'backlog') current.value.drawer = key
  else navigate(current.value, { view: 'issue', key })
}

// Pressing a tab shows it; dragging it up or down moves it (not the backlog tab, which stays
// first). The tab takes a neighbor's place once the pointer passes that neighbor's middle.
const dragging = ref(null)
function pressTab(e, tab) {
  state.active = tab.id
  if (tab.main) return
  const y0 = e.clientY
  const self = e.currentTarget
  const move = (ev) => {
    if (!dragging.value && Math.abs(ev.clientY - y0) < 4) return
    dragging.value = tab.id
    document.body.classList.add('dragging-tab')
    const others = [...self.parentElement.children].filter((el) => el !== self)
    moveTab(tab.id, others.filter((el) => {
      const r = el.getBoundingClientRect()
      return r.top + r.height / 2 < ev.clientY
    }).length)
  }
  const up = () => {
    removeEventListener('mousemove', move)
    removeEventListener('mouseup', up)
    document.body.classList.remove('dragging-tab')
    dragging.value = null
  }
  addEventListener('mousemove', move)
  addEventListener('mouseup', up)
}

const drawerOf = (tab) => routeOf(tab).view === 'backlog' && tab.drawer

// An issue's History opens in a drawer over its tab, or over the backlog's issue drawer. It only
// shows while the tab still shows the page it was opened from, so going elsewhere drops it.
const history = ref({}) // tab id → { key, at }
const spot = (tab) => `${routeKey(tab)}|${drawerOf(tab) || ''}`
const historyOf = (tab) => history.value[tab.id]?.at === spot(tab) && history.value[tab.id].key
const openHistory = (tab, key) => (history.value[tab.id] = { key, at: spot(tab) })
const closeHistory = (tab) => delete history.value[tab.id]

function expandDrawer(tab) {
  const key = tab.drawer
  tab.drawer = null
  openTab({ view: 'issue', key })
}

// Back closes the drawer first, so ⌘[ feels like leaving the issue.
function goBack() {
  if (historyOf(current.value)) closeHistory(current.value)
  else if (drawerOf(current.value)) current.value.drawer = null
  else go(current.value, -1)
}

// Every link in the app goes through here: issue links stay in the app, the rest go out.
function onLinkClick(e) {
  if (e.defaultPrevented || (e.type === 'auxclick' && e.button !== 1)) return
  const a = e.target.closest('a[href]')
  if (!a) return
  // Links in a text box being edited don't open; the editor places the cursor instead.
  if (a.isContentEditable) return e.preventDefault()
  const href = a.getAttribute('href')
  if (href.startsWith('#')) return
  e.preventDefault()
  const key = issueKeyFromUrl(a.href)
  const background = mod(e) || e.type === 'auxclick'
  // target="_blank" (the issue breadcrumbs) opens a new tab, like Jira's.
  if (key && a.target === '_blank' && !background) openTab({ view: 'issue', key })
  else if (key) openIssue(key, background)
  else openExternal(a.href)
}

function onKey(e) {
  const k = e.key.toLowerCase()
  if (k === 'escape' && !e.target.closest('input, textarea, select')) {
    if (historyOf(current.value)) return closeHistory(current.value)
    if (drawerOf(current.value)) return (current.value.drawer = null)
  }
  if (e.ctrlKey && k === 'tab') return e.preventDefault(), cycle(e.shiftKey ? -1 : 1)
  if (isWin && e.altKey && k === 'arrowleft') return e.preventDefault(), goBack()
  if (!mod(e)) return
  const shortcuts = {
    t: () => (e.shiftKey ? reopenTab() : newTab()),
    w: () => closeTab(state.active),
    r: () => current.value.nonce++,
    k: focusSearch,
    n: openCreate,
    '[': goBack,
    '{': () => cycle(-1),
    '}': () => cycle(1),
  }
  if (/^[1-8]$/.test(k)) shortcuts[k] = () => activateIndex(Number(k) - 1)
  if (k === '9') shortcuts[k] = () => activateIndex(-1)
  const action = shortcuts[k]
  if (action && !e.altKey) {
    e.preventDefault()
    action()
  }
}

function onDeepLink(urls) {
  for (const url of urls || []) {
    const key = issueKeyFromUrl(url)
    if (key) openTab({ view: 'issue', key })
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onKey)
  window.addEventListener('click', onLinkClick)
  window.addEventListener('auxclick', onLinkClick)
  auth.email = await invoke('auth_email')
  auth.checked = true
  onDeepLink(await getCurrent())
  await onOpenUrl(onDeepLink)
})
</script>

<template>
  <LoginView v-if="auth.checked && !auth.email" />
  <div v-else-if="auth.checked" class="shell">
    <nav class="sidebar">
      <div class="resizer" title="Drag to resize, double-click to reset"
        @mousedown="tabsWidth.start" @dblclick="tabsWidth.reset" />
      <div class="side-head" data-tauri-drag-region />
      <div class="brand" data-tauri-drag-region>
        <div class="app-name" data-tauri-drag-region>bjir</div>
        <div class="app-sub" data-tauri-drag-region>bukan Jira</div>
      </div>
      <div class="side-actions">
      <button class="primary create-btn" :title="`Create (${keyLabel('⌘N')})`" @click="openCreate">
        <Icon name="plus" class="icon" />
        Create
      </button>
      <button class="tab-new" :title="`New tab (${keyLabel('⌘T')})`" @click="newTab">
        <Icon name="plus" class="icon" />
        New tab
      </button>
      <form v-if="keyBox" class="keybox" @submit.prevent="submitKey">
        <input
          ref="keyEl"
          v-model="keyInput"
          spellcheck="false"
          placeholder="Jira ID"
          @keydown.esc="keyBox = false"
          @blur="keyBox = false"
        />
      </form>
      <button v-else class="tab-new" title="Open an issue by its key in a new tab" @click="openKeyBox">
        <svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"
          stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 11.5 11.5 4.5M6 4.5h5.5V10" /></svg>
        Go to issue
      </button>
      </div>
      <TransitionGroup tag="div" name="tab" class="tab-list">
        <div
          v-for="tab in state.tabs"
          :key="tab.id"
          class="tab"
          :class="{ active: tab.id === state.active, dragging: tab.id === dragging }"
          :title="tabTitle(tab)"
          @mousedown.left="pressTab($event, tab)"
          @auxclick.middle.prevent.stop="closeTab(tab.id)"
        >
          <img v-if="routeOf(tab).view === 'issue' && tab.icon" class="icon" :src="assetUrl(tab.icon)" alt="" />
          <svg v-else-if="routeOf(tab).view === 'backlog'" class="icon" viewBox="0 0 16 16" fill="currentColor">
            <rect x="2" y="3" width="12" height="2" rx="1" /><rect x="2" y="7" width="12" height="2" rx="1" />
            <rect x="2" y="11" width="8" height="2" rx="1" />
          </svg>
          <svg v-else-if="routeOf(tab).view === 'search'" class="icon" viewBox="0 0 16 16" fill="none"
            stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
            <circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14" />
          </svg>
          <span v-else class="icon" />
          <span class="tab-title">{{ tabTitle(tab) }}</span>
          <button v-if="!tab.main" class="tab-close" :title="`Close tab (${keyLabel('⌘W')})`" @click.stop="closeTab(tab.id)"><Icon name="close" :size="12" /></button>
        </div>
      </TransitionGroup>
    </nav>
    <div class="main">
    <div class="toolbar" data-tauri-drag-region>
      <button :disabled="current.pos === 0 && !drawerOf(current)" :title="isWin ? 'Back (Alt+←)' : 'Back (⌘[)'" @click="goBack"><Icon name="back" /></button>
      <button :title="`Reload (${keyLabel('⌘R')})`" @click="current.nonce++"><Icon name="reload" /></button>
      <span class="toolbar-space" data-tauri-drag-region />
      <SearchBar ref="searchBar" @open="openSearched" />
      <button :title="theme === 'dark' ? 'Light mode' : 'Dark mode'" @click="toggleTheme">
        <Icon :name="theme === 'dark' ? 'sun' : 'moon'" />
      </button>
      <!-- Windows has no title bar here (title bar option B), so the window buttons sit at the end. -->
      <div v-if="isWin" class="win-ctls">
        <button title="Minimize" @click="getCurrentWindow().minimize()"><Icon name="minimize" /></button>
        <button title="Maximize" @click="getCurrentWindow().toggleMaximize()"><Icon name="maximize" /></button>
        <button class="win-close" title="Close" @click="getCurrentWindow().close()"><Icon name="close" /></button>
      </div>
    </div>
    <div
      v-for="tab in state.tabs"
      v-show="tab.id === state.active"
      :key="tab.id"
      class="page"
    >
      <div class="page-scroll">
      <IssueView
        v-if="routeOf(tab).view === 'issue'"
        :key="routeKey(tab)"
        :issue-key="routeOf(tab).key"
        :active="tab.id === state.active"
        :nonce="tab.nonce"
        @title="tab.title = $event"
        @clone="openClone"
        @history="openHistory(tab, $event)"
        @icon="tab.icon = $event"
      />
      <BacklogView
        v-else-if="routeOf(tab).view === 'backlog'"
        :key="routeKey(tab)"
        :active="tab.id === state.active"
        :nonce="tab.nonce"
      />
      <div v-else-if="routeOf(tab).view === 'new'" class="empty new-tab">
        Search above for an issue (or type a key, Jira link or JQL).
      </div>
      <SearchView
        v-else
        :key="routeKey(tab)"
        :jql="routeOf(tab).jql"
        :active="tab.id === state.active"
        :nonce="tab.nonce"
      />
      </div>
      <Drawer :open="!!drawerOf(tab)" @close="tab.drawer = null">
        <template #bar>
          <button title="Open in a new tab" @click="expandDrawer(tab)"><Icon name="expand" /></button>
        </template>
        <IssueView
          :key="tab.drawer"
          :issue-key="tab.drawer"
          :active="tab.id === state.active"
          :nonce="tab.nonce"
          @clone="openClone"
          @history="openHistory(tab, $event)"
        />
      </Drawer>
      <Drawer :open="!!historyOf(tab)" class="history-drawer" @close="closeHistory(tab)">
        <HistoryView :key="historyOf(tab)" :issue-key="historyOf(tab)" />
      </Drawer>
    </div>
    </div>
    <CreateIssueModal v-if="createIn !== null" :project="createIn" :clone-of="cloneOf"
      @created="onCreated" @close="closeCreate" />
  </div>
</template>
