// Rich text ↔ Jira's document format (ADF), with no app imports so node --test can run it.
// Works on anything shaped like the DOM (nodeType, nodeName, childNodes, nodeValue,
// getAttribute), so tests can pass plain objects.

const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE',
  'PRE', 'HR', 'TABLE', 'TBODY', 'THEAD', 'TR', 'TD', 'TH'])
const MARK = { STRONG: 'strong', B: 'strong', EM: 'em', I: 'em', U: 'underline', S: 'strike',
  STRIKE: 'strike', DEL: 'strike', CODE: 'code' }
export const LINKABLE = /^(https?:|mailto:)/i
const URL_RE = /https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'"]/g

const kids = (n) => [...(n.childNodes || [])]
const isEl = (n, ...names) => n.nodeType === 1 && (!names.length || names.includes(n.nodeName))

// ADF lets code go only with a link: code drops the other marks, and marks on code are ignored.
function addMark(marks, m) {
  if (marks.some((x) => x.type === 'code') && m.type !== 'link') return marks
  if (m.type === 'code') return [...marks.filter((x) => x.type === 'link'), m]
  return marks.some((x) => x.type === m.type) ? marks : [...marks, m]
}

const textNode = (text, marks) => (marks.length ? { type: 'text', text, marks } : { type: 'text', text })

// Plain URLs in text become links, like Jira's editor does as you type.
function linkify(text, marks) {
  if (marks.some((m) => m.type === 'link' || m.type === 'code')) return [textNode(text, marks)]
  const out = []
  let at = 0
  for (const m of text.matchAll(URL_RE)) {
    if (m.index > at) out.push(textNode(text.slice(at, m.index), marks))
    out.push(textNode(m[0], [...marks, { type: 'link', attrs: { href: m[0] } }]))
    at = m.index + m[0].length
  }
  if (at < text.length) out.push(textNode(text.slice(at), marks))
  return out
}

function inline(n, marks) {
  if (n.nodeType === 3) {
    const text = n.nodeValue.replace(/[\s ]+/g, ' ')
    return text ? linkify(text, marks) : []
  }
  if (!isEl(n)) return []
  const mention = n.getAttribute?.('data-mention-id')
  if (mention) return [{ type: 'mention', attrs: { id: mention, text: n.textContent || '' } }]
  if (n.nodeName === 'BR') return [{ type: 'hardBreak' }]
  if (n.nodeName === 'IMG' || n.nodeName === 'SCRIPT' || n.nodeName === 'STYLE') return []
  let m = marks
  if (MARK[n.nodeName]) m = addMark(m, { type: MARK[n.nodeName] })
  const href = n.nodeName === 'A' && n.getAttribute('href')
  if (href && LINKABLE.test(href)) m = addMark(m, { type: 'link', attrs: { href } })
  return kids(n).flatMap((k) => inline(k, m))
}

// Joins neighboring text with the same marks, trims spaces and breaks at both ends, drops
// empty text.
const sameMarks = (a, b) => JSON.stringify(a.marks) === JSON.stringify(b.marks)
function trim(content) {
  const c = []
  for (const x of content) {
    const prev = c.at(-1)
    if (x.type === 'text' && prev?.type === 'text' && sameMarks(prev, x)) {
      c[c.length - 1] = { ...prev, text: prev.text + x.text }
    }
    else if (x.type !== 'text' || x.text) c.push(x)
  }
  while (c[0]?.type === 'hardBreak') c.shift()
  while (c.at(-1)?.type === 'hardBreak') c.pop()
  if (c[0]?.type === 'text') c[0] = { ...c[0], text: c[0].text.replace(/^ +/, '') }
  const last = c.at(-1)
  if (last?.type === 'text') c[c.length - 1] = { ...last, text: last.text.replace(/ +$/, '') }
  return c.filter((x) => x.type !== 'text' || x.text)
}

// A list item holds a paragraph first, then paragraphs, lists and code only.
function itemContent(blocks) {
  const c = blocks.flatMap((b) => {
    if (b.type === 'heading') return [{ type: 'paragraph', content: b.content }]
    if (b.type === 'blockquote') return b.content
    return b.type === 'rule' ? [] : [b]
  })
  if (c[0]?.type !== 'paragraph') c.unshift({ type: 'paragraph', content: [] })
  return c
}

function list(n) {
  const items = []
  for (const k of kids(n)) {
    if (isEl(k, 'LI')) items.push({ type: 'listItem', content: itemContent(blocks(kids(k))) })
    // WebKit's indent puts the nested list next to the item, not inside it.
    else if (isEl(k, 'UL', 'OL') && items.length) items.at(-1).content.push(...list(k))
    else if (isEl(k, 'UL', 'OL')) items.push({ type: 'listItem', content: itemContent(list(k)) })
  }
  return items.length ? [{ type: n.nodeName === 'UL' ? 'bulletList' : 'orderedList', content: items }] : []
}

// Attributes fromAdf stashed on an element (code language, list start, table and cell sizes).
function kept(n) {
  try { return JSON.parse(n.getAttribute?.('data-adf') || 'null') } catch { return null }
}
const withAttrs = (node, n) => (kept(n) ? { ...node, attrs: kept(n) } : node)

function table(n) {
  const rows = []
  const walk = (el) => kids(el).forEach((k) => (isEl(k, 'TR') ? rows.push(k) : isEl(k, 'THEAD', 'TBODY', 'TFOOT') && walk(k)))
  walk(n)
  const content = rows.map((tr) => ({
    type: 'tableRow',
    content: kids(tr).filter((c) => isEl(c, 'TD', 'TH')).map((c) => {
      const b = blocks(kids(c))
      return withAttrs({ type: c.nodeName === 'TH' ? 'tableHeader' : 'tableCell',
        content: b.length ? b : [{ type: 'paragraph', content: [] }] }, c)
    }),
  })).filter((r) => r.content.length)
  return content.length ? [withAttrs({ type: 'table', content }, n)] : []
}

function block(n) {
  switch (n.nodeName) {
    case 'UL': case 'OL': return list(n).map((l) => withAttrs(l, n))
    case 'TABLE': return table(n)
    case 'PRE': {
      const text = n.textContent.replace(/\n$/, '')
      return text ? [withAttrs({ type: 'codeBlock', content: [{ type: 'text', text }] }, n)] : []
    }
    case 'HR': return [{ type: 'rule' }]
    case 'BLOCKQUOTE': {
      const c = blocks(kids(n)).flatMap((b) => (b.type === 'blockquote' ? b.content : [b]))
        .filter((b) => b.type !== 'rule' && b.type !== 'heading')
      return c.length ? [{ type: 'blockquote', content: c }] : []
    }
    case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6': {
      const c = trim(kids(n).flatMap((k) => inline(k, [])))
      return c.length ? [{ type: 'heading', attrs: { level: Number(n.nodeName[1]) }, content: c }] : []
    }
    default: return blocks(kids(n))
  }
}

// Inline runs between blocks become paragraphs; empty lines are dropped.
function blocks(nodes) {
  const out = []
  let run = []
  const flush = () => {
    const c = trim(run)
    if (c.length) out.push({ type: 'paragraph', content: c })
    run = []
  }
  for (const n of nodes) {
    if (isEl(n) && BLOCK.has(n.nodeName)) {
      flush()
      out.push(...block(n))
    } else run.push(...inline(n, []))
  }
  flush()
  return out
}

// ADF → HTML for the editor. Returns null when the document holds something the editor can't
// keep (images, panels, colors, dates…), so saving it would lose content.
const TAG = { strong: 'strong', em: 'em', underline: 'u', strike: 's', code: 'code' }
const attrsOf = (node) => (node.attrs && Object.keys(node.attrs).length
  ? ` data-adf="${esc(JSON.stringify(node.attrs))}"` : '')
export function fromAdf(doc) {
  const html = (node) => {
    const inner = () => {
      const parts = (node.content || []).map(html)
      return parts.includes(null) ? null : parts.join('')
    }
    const wrap = (tag, keep) => {
      const i = inner()
      return i == null ? null : `<${tag}${keep ? attrsOf(node) : ''}>${i}</${tag}>`
    }
    switch (node.type) {
      case 'doc': return inner()
      case 'paragraph': return wrap('p')
      case 'heading': return wrap(`h${Math.min(Math.max(node.attrs?.level || 1, 1), 6)}`)
      case 'bulletList': return wrap('ul')
      case 'orderedList': return wrap('ol', true)
      case 'listItem': return wrap('li')
      case 'blockquote': return wrap('blockquote')
      case 'table': return wrap('table', true)
      case 'tableRow': return wrap('tr')
      case 'tableHeader': return wrap('th', true)
      case 'tableCell': return wrap('td', true)
      case 'rule': return '<hr>'
      case 'hardBreak': return '<br>'
      case 'codeBlock': return `<pre${attrsOf(node)}>${esc((node.content || []).map((t) => t.text).join(''))}</pre>`
      case 'mention': return `<span class="mention" contenteditable="false" data-mention-id="${esc(node.attrs.id)}">${esc(node.attrs.text || '')}</span>`
      case 'emoji': return esc(node.attrs?.text || node.attrs?.shortName || '')
      case 'inlineCard': {
        const url = node.attrs?.url
        return url && LINKABLE.test(url) ? `<a href="${esc(url)}">${esc(url)}</a>` : null
      }
      case 'text': {
        // Text made by other tools can hold newlines, which Jira shows as line breaks.
        let out = esc(node.text || '').replace(/\n/g, '<br>')
        for (const m of node.marks || []) {
          if (m.type === 'link') {
            if (!LINKABLE.test(m.attrs?.href || '')) return null
            out = `<a href="${esc(m.attrs.href)}">${out}</a>`
          } else if (TAG[m.type]) out = `<${TAG[m.type]}>${out}</${TAG[m.type]}>`
          else return null
        }
        return out
      }
      default: return null
    }
  }
  return doc ? html(doc) : ''
}

export const toAdf = (root) => ({ type: 'doc', version: 1, content: blocks(kids(root)) })
export const isEmptyAdf = (doc) => !doc.content.length

// Pasted HTML cut down to what the editor and ADF know: allowed tags with no attributes (links
// keep an http, https or mailto href); everything else is unwrapped, and scripts, styles and
// images are dropped. Returns the cleaned HTML text.
const KEEP = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'STRIKE', 'DEL', 'CODE', 'PRE',
  'A', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR'])
const DROP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'META', 'LINK', 'TITLE', 'IMG', 'SVG', 'BUTTON',
  'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'NOSCRIPT', 'INPUT', 'SELECT', 'TEXTAREA'])
export const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export function cleanPaste(node) {
  if (node.nodeType === 3) return esc(node.nodeValue)
  if (!isEl(node) || DROP.has(node.nodeName)) return ''
  const inner = kids(node).map(cleanPaste).join('')
  // Divs and table rows stand for lines; keep them as paragraphs.
  const name = ['DIV', 'TR', 'SECTION', 'ARTICLE'].includes(node.nodeName) ? 'P' : node.nodeName
  if (!KEEP.has(name)) return inner
  if (name === 'BR' || name === 'HR') return `<${name.toLowerCase()}>`
  const href = name === 'A' && node.getAttribute('href')
  const attr = href && LINKABLE.test(href) ? ` href="${esc(href)}"` : ''
  if (name === 'A' && !attr) return inner
  const tag = name.toLowerCase()
  return `<${tag}${attr}>${inner}</${tag}>`
}
