import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanPaste, fromAdf, toAdf } from './adf.js'

// A tiny stand-in for DOM nodes.
const t = (nodeValue) => ({ nodeType: 3, nodeValue, get textContent() { return nodeValue } })
const el = (nodeName, attrs, ...childNodes) => ({
  nodeType: 1, nodeName, childNodes,
  getAttribute: (k) => attrs?.[k] ?? null,
  get textContent() { return childNodes.map((c) => c.textContent).join('') },
})
const doc = (...kids) => toAdf(el('DIV', null, ...kids)).content
const p = (...content) => ({ type: 'paragraph', content })
const txt = (text, ...marks) => (marks.length ? { type: 'text', text, marks } : { type: 'text', text })

test('toAdf: lines, marks and a code mark that drops the others', () => {
  assert.deepEqual(doc(
    t('Hello '), el('B', null, t('bold '), el('CODE', null, t('x'))),
    el('DIV', null, el('BR')),
    el('DIV', null, el('I', null, t('second')), t(' line')),
  ), [
    p(txt('Hello '), txt('bold ', { type: 'strong' }), txt('x', { type: 'code' })),
    p(txt('second', { type: 'em' }), txt(' line')),
  ])
})

test('toAdf: links, bare URLs and unsafe hrefs', () => {
  const href = 'https://github.com/gdncomm/game-backend/pull/193'
  assert.deepEqual(doc(el('P', null,
    el('A', { href }, t('gdncomm/game-backend#193')),
    t(' see https://example.com/a?b=1. and '),
    el('A', { href: 'javascript:alert(1)' }, t('bad')),
  )), [p(
    txt('gdncomm/game-backend#193', { type: 'link', attrs: { href } }),
    txt(' see '),
    txt('https://example.com/a?b=1', { type: 'link', attrs: { href: 'https://example.com/a?b=1' } }),
    txt('. and bad'),
  )])
})

test('toAdf: the pasted quote with a numbered list and inline code', () => {
  assert.deepEqual(doc(el('BLOCKQUOTE', null,
    el('P', null, t('cannot take in SP23, still waiting on:')),
    t('\n  '),
    el('OL', null,
      t('\n'),
      el('LI', null, t('PR set to '), el('CODE', null, t('GAME_BACKEND_STAMP'))),
      el('LI', null, el('P', null, t('answers'))),
    ),
  )), [{
    type: 'blockquote',
    content: [
      p(txt('cannot take in SP23, still waiting on:')),
      { type: 'orderedList', content: [
        { type: 'listItem', content: [p(txt('PR set to '), txt('GAME_BACKEND_STAMP', { type: 'code' }))] },
        { type: 'listItem', content: [p(txt('answers'))] },
      ] },
    ],
  }])
})

test('toAdf: nested lists, code blocks, headings and mentions', () => {
  assert.deepEqual(doc(
    el('H2', null, t('Title')),
    el('UL', null, el('LI', null, t('a')), el('UL', null, el('LI', null, t('b')))),
    el('PRE', null, t('line 1\nline 2\n')),
    el('P', null, el('SPAN', { 'data-mention-id': 'acc-1' }, t('@Arnold')), t(' hi')),
  ), [
    { type: 'heading', attrs: { level: 2 }, content: [txt('Title')] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [
      p(txt('a')),
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(txt('b'))] }] },
    ] }] },
    { type: 'codeBlock', content: [txt('line 1\nline 2')] },
    p({ type: 'mention', attrs: { id: 'acc-1', text: '@Arnold' } }, txt(' hi')),
  ])
})

test('cleanPaste: keeps known tags, strips attributes, drops scripts and images', () => {
  const html = cleanPaste(el('BODY', null,
    el('DIV', { style: 'color:red' }, el('SPAN', null, t('a < b')), el('IMG', { src: 'x' })),
    el('SCRIPT', null, t('alert(1)')),
    el('A', { href: 'https://x.test/"q', onclick: 'x' }, t('link')),
    el('A', { href: 'javascript:x' }, t('bad')),
  ))
  assert.equal(html, '<p>a &lt; b</p><a href="https://x.test/&quot;q">link</a>bad')
})

test('fromAdf: editor HTML, kept attributes, and null for content it can\'t keep', () => {
  const link = { type: 'link', attrs: { href: 'https://x.io' } }
  assert.equal(fromAdf({ type: 'doc', content: [
    p(txt('a<b ', { type: 'strong' }), txt('go', link), { type: 'hardBreak' }, { type: 'emoji', attrs: { text: '🙂' } }),
    { type: 'orderedList', attrs: { order: 3 }, content: [{ type: 'listItem', content: [p(txt('i'))] }] },
    { type: 'codeBlock', attrs: { language: 'js' }, content: [txt('x < 1')] },
    p({ type: 'inlineCard', attrs: { url: 'https://y.io' } }),
  ] }), '<p><strong>a&lt;b </strong><a href="https://x.io">go</a><br>🙂</p>'
    + '<ol data-adf="{&quot;order&quot;:3}"><li><p>i</p></li></ol>'
    + '<pre data-adf="{&quot;language&quot;:&quot;js&quot;}">x &lt; 1</pre>'
    + '<p><a href="https://y.io">https://y.io</a></p>')
  assert.equal(fromAdf(null), '')
  assert.equal(fromAdf({ type: 'doc', content: [p(txt('Area:\nBRS-1 - a\n\nEnd'))] }), '<p>Area:<br>BRS-1 - a<br><br>End</p>')
  assert.equal(fromAdf({ type: 'doc', content: [{ type: 'mediaSingle', content: [] }] }), null)
  assert.equal(fromAdf({ type: 'doc', content: [p(txt('red', { type: 'textColor', attrs: { color: '#f00' } }))] }), null)
  assert.equal(fromAdf({ type: 'doc', content: [p(txt('x', { type: 'link', attrs: { href: 'javascript:1' } }))] }), null)
})

test('toAdf: tables keep their cells and sizes', () => {
  const size = JSON.stringify({ colwidth: [120] })
  assert.deepEqual(doc(el('TABLE', { 'data-adf': JSON.stringify({ layout: 'default' }) },
    el('TBODY', null,
      el('TR', null, el('TH', { 'data-adf': size }, el('P', null, t('Section'))), el('TH', null)),
      el('TR', null, el('TD', null, t('a ')), el('TD', null, el('UL', null, el('LI', null, t('b'))))),
    ))), [{
    type: 'table', attrs: { layout: 'default' }, content: [
      { type: 'tableRow', content: [
        { type: 'tableHeader', attrs: { colwidth: [120] }, content: [p(txt('Section'))] },
        { type: 'tableHeader', content: [p()] },
      ] },
      { type: 'tableRow', content: [
        { type: 'tableCell', content: [p(txt('a'))] },
        { type: 'tableCell', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [p(txt('b'))] }] }] },
      ] },
    ],
  }])
})
