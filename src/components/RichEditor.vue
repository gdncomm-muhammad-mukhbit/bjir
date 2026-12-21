<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { LINKABLE, cleanPaste, esc, toAdf } from '../adf.js'
import Icon from './Icon.vue'
import { keyLabel, mod } from '../links.js'

// Jira-style rich text box: a toolbar over an editable area. Pasted rich text keeps its
// formatting, cut down by cleanPaste to what Jira's document format (ADF) can hold.
// Exposes adf(), clear(), load(html), focus(), mention(user) and empty. Emits submit (⌘↩) and cancel (Esc).
defineProps({ placeholder: String })
const emit = defineEmits(['submit', 'cancel'])
const area = ref(null)
const linkEl = ref(null)
const empty = ref(true)
const on = ref({}) // which toolbar buttons are on where the cursor is
const linkOpen = ref(false)
const linkUrl = ref('')
let saved = null // the selection while the link box has focus

// The nearest element with one of these tags around the cursor, inside the editor.
function around(...tags) {
  let n = getSelection().anchorNode
  while (n && n !== area.value) {
    if (tags.includes(n.nodeName)) return n
    n = n.parentNode
  }
  return null
}
const inEditor = () => area.value?.contains(getSelection().anchorNode)

function update() {
  const a = area.value
  empty.value = !a.textContent.trim() && !a.querySelector('[data-mention-id], li, hr')
  if (!inEditor()) return
  const state = (c) => document.queryCommandState(c)
  on.value = {
    bold: state('bold'), italic: state('italic'), underline: state('underline'),
    strike: state('strikeThrough'), ul: state('insertUnorderedList'), ol: state('insertOrderedList'),
    code: !!around('CODE'), quote: !!around('BLOCKQUOTE'), pre: !!around('PRE'), link: !!around('A'),
  }
}

function exec(cmd, value) {
  area.value.focus()
  document.execCommand(cmd, false, value)
  update()
}
// Quote and code block switch the current block on and off.
const block = (tag) => exec('formatBlock', around(tag.toUpperCase()) ? 'div' : tag)

function toggleCode() {
  const code = around('CODE')
  if (code) {
    code.replaceWith(document.createTextNode(code.textContent))
    return update()
  }
  const text = getSelection().toString()
  if (text) exec('insertHTML', `<code>${esc(text)}</code>`)
}

function openLink() {
  const s = getSelection()
  saved = inEditor() && s.rangeCount ? s.getRangeAt(0) : null
  linkUrl.value = around('A')?.getAttribute('href') || ''
  linkOpen.value = true
  nextTick(() => linkEl.value.focus())
}
function applyLink() {
  const url = linkUrl.value.trim()
  linkOpen.value = false
  area.value.focus()
  if (saved) getSelection().removeAllRanges(), getSelection().addRange(saved)
  if (!url) return around('A') && exec('unlink')
  const href = LINKABLE.test(url) ? url : `https://${url}`
  if (getSelection().isCollapsed) exec('insertHTML', `<a href="${esc(href)}">${esc(url)}</a>`)
  else exec('createLink', href)
}

// Rich text is cleaned before it goes in; plain text goes in as the web view pastes it.
function onPaste(e) {
  const html = e.clipboardData.getData('text/html')
  if (!html) return
  e.preventDefault()
  exec('insertHTML', cleanPaste(new DOMParser().parseFromString(html, 'text/html').body))
}

function onKey(e) {
  const k = e.key.toLowerCase()
  if (mod(e) && k === 'enter') return e.preventDefault(), emit('submit')
  if (k === 'escape') return emit('cancel')
  if (k === 'tab' && around('LI')) return e.preventDefault(), exec(e.shiftKey ? 'outdent' : 'indent')
  const mark = mod(e) && !e.shiftKey && !e.altKey && { b: 'bold', i: 'italic', u: 'underline' }[k]
  if (mark) e.preventDefault(), exec(mark)
}

// Starts the box with an @mention of someone (a reply), the cursor after it.
function mention(user) {
  area.value.innerHTML = `<span class="mention" contenteditable="false" data-mention-id="${esc(user.accountId)}">`
    + `@${esc(user.displayName)}</span>&nbsp;`
  area.value.focus()
  const r = document.createRange()
  r.selectNodeContents(area.value)
  r.collapse(false)
  getSelection().removeAllRanges()
  getSelection().addRange(r)
  update()
}

function clear() {
  area.value.innerHTML = ''
  update()
}
// html: trusted editor HTML from fromAdf, which escapes all text.
function load(html) {
  area.value.innerHTML = html
  update()
}

const onSelection = () => inEditor() && update()
onMounted(() => document.addEventListener('selectionchange', onSelection))
onBeforeUnmount(() => document.removeEventListener('selectionchange', onSelection))

defineExpose({ adf: () => toAdf(area.value), clear, load, focus: () => area.value.focus(), mention, empty })

const TOOLS = [
  { id: 'bold', title: keyLabel('Bold (⌘B)'), label: 'B', run: () => exec('bold') },
  { id: 'italic', title: keyLabel('Italic (⌘I)'), label: 'I', run: () => exec('italic') },
  { id: 'underline', title: keyLabel('Underline (⌘U)'), label: 'U', run: () => exec('underline') },
  { id: 'strike', title: 'Strikethrough', label: 'S', run: () => exec('strikeThrough') },
  { id: 'code', title: 'Code', icon: 'code', run: toggleCode },
  { sep: true },
  { id: 'ul', title: 'Bullet list', icon: 'bullets', run: () => exec('insertUnorderedList') },
  { id: 'ol', title: 'Numbered list', icon: 'numbers', run: () => exec('insertOrderedList') },
  { sep: true },
  { id: 'link', title: 'Link', icon: 'link', run: openLink },
  { id: 'quote', title: 'Quote', icon: 'quote', run: () => block('blockquote') },
  { id: 'pre', title: 'Code block', icon: 'codeblock', run: () => block('pre') },
]
</script>

<template>
  <div class="rte">
    <!-- mousedown.prevent keeps the selection in the text while a button is clicked. -->
    <div class="rte-tools" @mousedown.prevent>
      <template v-for="(t, i) in TOOLS" :key="i">
        <span v-if="t.sep" class="rte-sep" />
        <button v-else type="button" :class="['rte-' + t.id, { on: on[t.id] }]" :title="t.title" @click="t.run">
          <Icon v-if="t.icon" :name="t.icon" />
          <template v-else>{{ t.label }}</template>
        </button>
      </template>
      <form v-if="linkOpen" class="rte-link-form" @submit.prevent="applyLink" @mousedown.stop>
        <input ref="linkEl" v-model="linkUrl" placeholder="Paste a link, Enter to apply" spellcheck="false"
          @keydown.esc.stop.prevent="linkOpen = false" @blur="linkOpen = false" />
      </form>
    </div>
    <div ref="area" class="rte-area rich" :class="{ empty }" contenteditable="true" role="textbox"
      aria-multiline="true" :data-placeholder="placeholder" spellcheck="true"
      @input="update" @paste="onPaste" @keydown="onKey" />
  </div>
</template>
