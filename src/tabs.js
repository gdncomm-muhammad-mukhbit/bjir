import { reactive, watch } from 'vue'

// The first tab is the backlog's: it's always there, can't be closed and shows nothing else
// (issues open in its drawer). Every other tab is for issues and searches.
const BACKLOG = { view: 'backlog' }
const saved = JSON.parse(localStorage.getItem('tabs') || 'null')
let seq = Math.max(Date.now(), ...(saved?.tabs || []).map((t) => t.id))
const makeTab = (route) => ({ id: ++seq, stack: [route], pos: 0, title: '', nonce: 0 })

// Drops backlog pages from a tab's history (left from before the backlog had its own tab).
// Returns null when nothing is left.
function withoutBacklog(tab) {
  const keep = tab.stack.map((r, i) => [r, i]).filter(([r]) => r.view !== 'backlog')
  if (!keep.length) return null
  const pos = Math.max(0, keep.filter(([, i]) => i <= tab.pos).length - 1)
  return { ...tab, stack: keep.map(([r]) => r), pos }
}

const main = saved?.tabs?.find((t) => t.main) || { ...makeTab(BACKLOG), main: true }
Object.assign(main, { stack: [BACKLOG], pos: 0, title: '' })
export const state = reactive({
  tabs: [main, ...(saved?.tabs || []).filter((t) => t !== main).map(withoutBacklog).filter(Boolean)],
  active: saved?.active,
  closed: (saved?.closed || []).map(withoutBacklog).filter(Boolean),
})
if (!state.tabs.some((t) => t.id === state.active)) state.active = main.id

watch(state, () => localStorage.setItem('tabs', JSON.stringify(state)), { deep: true })

export const routeOf = (tab) => tab.stack[tab.pos]
export const activeTab = () => state.tabs.find((t) => t.id === state.active)
const activeIndex = () => state.tabs.findIndex((t) => t.id === state.active)
const showBacklog = () => (state.active = state.tabs[0].id)

// background: like ⌘-click in Chrome, opens next to the current tab without switching.
// An issue that's already showing in a tab switches to that tab (or, in the background, stays
// where it is) instead of opening a second one.
export function openTab(route, { background = false, atEnd = false } = {}) {
  if (route.view === 'backlog') return showBacklog()
  const open = route.view === 'issue' && state.tabs.find((t) => {
    const r = routeOf(t)
    return r.view === 'issue' && r.key.toUpperCase() === route.key.toUpperCase()
  })
  if (open) {
    if (!background) state.active = open.id
    return open
  }
  const tab = makeTab(route)
  state.tabs.splice(atEnd ? state.tabs.length : activeIndex() + 1, 0, tab)
  if (!background) state.active = tab.id
  return tab
}

// The backlog tab never navigates away: other pages open in a new tab instead.
// A blank new tab is replaced rather than kept in history.
export function navigate(tab, route) {
  if (route.view === 'backlog') return showBacklog()
  if (tab.main) return openTab(route)
  tab.stack.splice(routeOf(tab).view === 'new' ? tab.pos : tab.pos + 1)
  tab.stack.push(route)
  // Back history is kept to 50 pages, so a long-lived tab doesn't keep growing in memory and storage.
  if (tab.stack.length > 50) tab.stack.shift()
  tab.pos = tab.stack.length - 1
  tab.title = ''
  tab.icon = ''
}

export function go(tab, delta) {
  const pos = tab.pos + delta
  if (pos >= 0 && pos < tab.stack.length) tab.pos = pos
}

// ⌘W on the backlog tab only closes its drawer.
export function closeTab(id) {
  const i = state.tabs.findIndex((t) => t.id === id)
  if (i < 0) return
  if (state.tabs[i].main) return (state.tabs[i].drawer = null)
  const [tab] = state.tabs.splice(i, 1)
  state.closed.push(tab)
  if (state.closed.length > 20) state.closed.shift()
  if (state.active === id) state.active = state.tabs[Math.min(i, state.tabs.length - 1)].id
}

export function reopenTab() {
  const tab = state.closed.pop()
  if (!tab) return
  state.tabs.splice(Math.max(1, activeIndex() + 1), 0, tab)
  state.active = tab.id
}

// Moves a tab to index `to` (counted as if it were out of the list). The backlog tab stays first.
export function moveTab(id, to) {
  const from = state.tabs.findIndex((t) => t.id === id)
  to = Math.min(Math.max(1, to), state.tabs.length - 1)
  if (from < 1 || to === from) return
  state.tabs.splice(to, 0, ...state.tabs.splice(from, 1))
}

export function activateIndex(i) {
  const tab = state.tabs.at(i)
  if (tab) state.active = tab.id
}

export function cycle(delta) {
  const n = state.tabs.length
  activateIndex((activeIndex() + delta + n) % n)
}
