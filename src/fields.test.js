import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  backlogJql, cloneFields, createRows, historyRows, nextPart, textareasAsAdf, threadComments, criteriaPicked, criteriaSubtasks, editKind, monthGrid, startBefore, ttPercent, formatDuration, jiraDateTime, localInput, nestSubtasks, parseDuration, rankPeople,
} from './fields.js'

test('editKind', () => {
  const m = (schema, extra) => ({ schema, ...extra })
  assert.equal(editKind('x', undefined), null)
  assert.equal(editKind('timeoriginalestimate', m({ type: 'timetracking' })), 'estimate')
  assert.equal(editKind('timetracking', m({ type: 'timetracking' })), 'time')
  assert.equal(editKind('cf', m({ type: 'array', items: 'json', custom: 'x:gh-sprint' })), 'sprint')
  assert.equal(editKind('assignee', m({ type: 'user' })), 'user')
  assert.equal(editKind('cf', m({ type: 'array', items: 'user' })), 'users')
  assert.equal(editKind('priority', m({ type: 'priority' }, { allowedValues: [] })), 'pick')
  assert.equal(editKind('components', m({ type: 'array', items: 'component' }, { allowedValues: [] })), 'picks')
  assert.equal(editKind('labels', m({ type: 'array', items: 'string' })), 'strings')
  assert.equal(editKind('parent', m({ type: 'issuelink' })), 'parent')
  assert.equal(editKind('cf', m({ type: 'number' })), 'number')
  assert.equal(editKind('duedate', m({ type: 'date' })), 'date')
  assert.equal(editKind('cf', m({ type: 'datetime' })), 'datetime')
  assert.equal(editKind('cf', m({ type: 'any' })), null)
})

test('date-time round trip', () => {
  const out = jiraDateTime('2026-12-06T10:30')
  assert.match(out, /^2026-12-06T10:30:00\.000[+-]\d{4}$/)
  assert.equal(localInput(out), '2026-12-06T10:30')
})

test('rankPeople', () => {
  const a = { accountId: 'a' }, b = { accountId: 'b' }, c = { accountId: 'c' }
  const issues = [
    { fields: { assignee: a, reporter: a, customfield_10116: [b] } }, // a counted once here
    { fields: { assignee: b, reporter: c } },
    { fields: { customfield_11438: b } },
  ]
  assert.deepEqual(rankPeople(issues).map((u) => u.accountId), ['b', 'a', 'c'])
})

test('nestSubtasks', () => {
  const issue = (key, who, parent) => ({
    key,
    fields: { assignee: who && { accountId: who }, issuetype: { subtask: !!parent }, parent: parent && { key: parent } },
  })
  const issues = [
    issue('P1', 'me'), issue('S1', 'me', 'P1'), // same assignee as parent: folded in
    issue('P2', 'me'), issue('S2', 'qa', 'P2'), // different assignee: shown under parent
    issue('S3', 'me', 'P3'), issue('S4', 'me', 'P3'), // parent didn't match: parent added once
    issue('S5', 'me', 'P5'), // parent not found: subtask still shown
  ]
  const out = nestSubtasks(issues, [issue('P3', 'dev')])
  assert.deepEqual(out.map((i) => i.key), ['P1', 'P2', 'S2', 'P3', 'S3', 'S4', 'S5'])
  assert.equal(out[3].context, true)
  assert.equal(out[0].context, undefined)
})

test('durations', () => {
  assert.equal(formatDuration(5400), '1h 30m')
  assert.equal(formatDuration(144000 + 28800 * 2 + 60), '1w 2d 1m')
  assert.equal(formatDuration(0), '0m')
  assert.equal(parseDuration('1h 30m'), 5400)
  assert.equal(parseDuration('2w 4d 6h 45m'), 2 * 144000 + 4 * 28800 + 6 * 3600 + 45 * 60)
  assert.equal(parseDuration('1.5h'), 5400)
  assert.equal(parseDuration(' 3D '), 86400)
  assert.equal(parseDuration(''), null)
  assert.equal(parseDuration('90'), null)
  assert.equal(parseDuration('30m 1h'), null)
  assert.equal(parseDuration('abc'), null)
})

test('backlogJql', () => {
  const f = 'customfield_10500'
  assert.equal(backlogJql([], f), 'issuetype not in subTaskIssueTypes()')
  assert.equal(backlogJql(['a1', 'b2'], f), 'assignee in ("a1","b2")')
  assert.equal(backlogJql([], f, ['Dev Done']),
    'issuetype not in subTaskIssueTypes() AND (cf[10500] in ("Dev Done"))')
  assert.equal(backlogJql(['a1'], f, ['Say "hi"', null]),
    'assignee in ("a1") AND (cf[10500] in ("Say \\"hi\\"") OR cf[10500] is EMPTY'
    + ' OR issuetype in subTaskIssueTypes())')
  assert.equal(backlogJql([], f, [null]),
    'issuetype not in subTaskIssueTypes() AND (cf[10500] is EMPTY)')
  assert.equal(backlogJql([], undefined, ['x']), 'issuetype not in subTaskIssueTypes()')
})

test('criteriaPicked', () => {
  const i = (v) => ({ fields: { cf: v === undefined ? undefined : v && { value: v } } })
  assert.equal(criteriaPicked(i('Dev Done'), 'cf', ['Dev Done']), true)
  assert.equal(criteriaPicked(i('QA'), 'cf', ['Dev Done']), false)
  assert.equal(criteriaPicked(i(null), 'cf', [null]), true)
  assert.equal(criteriaPicked(i(undefined), 'cf', [null, 'QA']), true)
  assert.equal(criteriaPicked(i(undefined), 'cf', ['QA']), false)
})

test('criteriaSubtasks', () => {
  const story = (key, v) => ({ key, fields: { issuetype: {}, cf: v && { value: v } } })
  const sub = (key, parent) => ({ key, fields: { issuetype: { subtask: true }, parent: { key: parent } } })
  const issues = [story('A', 'QA'), sub('A-1', 'A'), sub('B-1', 'B'), sub('C-1', 'C'), sub('D-1', 'D')]
  const parents = [story('B', 'QA'), story('C', 'Dev'), story('D')]
  const r = criteriaSubtasks(issues, parents, 'cf', ['QA'])
  assert.deepEqual(r.issues.map((i) => i.key), ['A', 'A-1', 'B-1'])
  assert.deepEqual(r.parents.map((i) => i.key), ['B'])
  const none = criteriaSubtasks(issues, parents, 'cf', [null])
  assert.deepEqual(none.issues.map((i) => i.key), ['A', 'A-1', 'D-1'])
})

test('startBefore', () => {
  const now = new Date(2026, 11, 10, 5, 26).getTime()
  assert.equal(startBefore(now, 7200), '2026-12-10T03:26')
  assert.equal(startBefore(now, 6 * 3600), '2026-12-09T23:26')
  assert.equal(startBefore(now, 0), '2026-12-10T05:26')
})

test('monthGrid', () => {
  const g = monthGrid(2026, 11) // December 2026 starts on a Tuesday
  assert.equal(g.length, 42)
  assert.deepEqual(g[0], { y: 2026, m: 10, d: 30, out: true })
  assert.deepEqual(g[1], { y: 2026, m: 11, d: 1, out: false })
  assert.deepEqual(g[31], { y: 2026, m: 11, d: 31, out: false })
  assert.deepEqual(g[41], { y: 2027, m: 0, d: 10, out: true })
  assert.deepEqual(monthGrid(2026, 5)[0], { y: 2026, m: 5, d: 1, out: false }) // June 2026: Monday
})

test('ttPercent', () => {
  const h = 3600
  assert.equal(ttPercent(2 * h, 2 * h, 4 * h), 50)
  assert.equal(ttPercent(2 * h, 0, 4 * h), 50) // closed: remaining zeroed
  assert.equal(ttPercent(6 * h, 0, 4 * h), 100) // over the estimate
  assert.equal(ttPercent(1 * h, 3 * h, 0), 25) // no original estimate
  assert.equal(ttPercent(0, 0, 0), 0)
})

test('createRows: required without a default, extras and sprint, in Jira order', () => {
  const f = (fieldId, schema, more = {}) => ({ fieldId, name: fieldId, schema, ...more })
  const rows = createRows([
    f('summary', { type: 'string' }, { required: true }),
    f('assignee', { type: 'user' }),
    f('customfield_1', { type: 'string' }),
    f('customfield_2', { type: 'option' }, { required: true, allowedValues: [] }),
    f('priority', { type: 'priority' }, { required: true, hasDefaultValue: true, allowedValues: [] }),
    f('customfield_3', { type: 'array', items: 'json', custom: 'x:gh-sprint' }),
    f('timetracking', { type: 'timetracking' }, { required: true }),
    f('reporter', { type: 'user' }, { required: true }),
  ])
  assert.deepEqual(rows.map((r) => [r.id, r.kind]), [
    ['assignee', 'user'], ['customfield_2', 'pick'], ['priority', 'pick'],
    ['customfield_3', 'sprint'], ['timetracking', null],
  ])
})

test('threadComments: replies under their parent, threads newest first', () => {
  const out = threadComments([
    { id: '1' }, { id: '2', parentId: 1 }, { id: '3' }, { id: '4', parentId: '1' }, { id: '5', parentId: 99 },
  ])
  assert.deepEqual(out.map((c) => [c.id, c.replies.map((r) => r.id)]), [['5', []], ['3', []], ['1', ['2', '4']]])
})

test('cloneFields: copies create-screen fields in the shape Jira creates with', () => {
  const meta = [
    { fieldId: 'summary', schema: { type: 'string' } },
    { fieldId: 'assignee', schema: { type: 'user' } },
    { fieldId: 'priority', schema: { type: 'priority' }, allowedValues: [] },
    { fieldId: 'labels', schema: { type: 'array', items: 'string' } },
    { fieldId: 'parent', schema: { type: 'issuelink' } },
    { fieldId: 'cf_sprint', schema: { type: 'array', custom: 'com.pyxis.greenhopper.jira:gh-sprint' } },
    { fieldId: 'cf_points', schema: { type: 'number' } },
    { fieldId: 'cf_notes', schema: { type: 'string', custom: 'x:textarea' } },
    { fieldId: 'cf_cascade', schema: { type: 'option-with-child' } },
    { fieldId: 'components', schema: { type: 'array', items: 'component' } },
    { fieldId: 'cf_empty', schema: { type: 'string' } },
  ]
  const doc = { type: 'doc', version: 1, content: [] }
  const src = {
    summary: 'Old', assignee: { accountId: 'a1', displayName: 'Ann' }, priority: { id: '3', name: 'Medium' },
    labels: ['x', 'y'], parent: { key: 'ULP-1', id: '9' },
    cf_sprint: [{ id: 1, name: 'SP1', state: 'closed' }, { id: 2, name: 'SP2', state: 'active' }],
    cf_points: 3, cf_notes: doc, cf_cascade: { id: '5', value: 'A', child: { id: '6', value: 'B' } },
    components: [{ id: '7', name: 'Web' }], cf_empty: '',
  }
  const { values, picked } = cloneFields(meta, src)
  assert.deepEqual(values, {
    assignee: { accountId: 'a1' }, priority: { id: '3' }, labels: ['x', 'y'], parent: { key: 'ULP-1' },
    cf_sprint: 2, cf_points: 3, cf_notes: doc, cf_cascade: { id: '5', child: { id: '6' } },
    components: [{ id: '7' }],
  })
  assert.deepEqual(picked.assignee, [{ id: 'a1', label: 'Ann', icon: undefined }])
  assert.equal(picked.labels, 'x, y')
  assert.equal(picked.cf_sprint[0].label, 'SP2')
  // A closed sprint alone isn't copied: Jira only takes an open one.
  assert.equal('cf_sprint' in cloneFields(meta, { cf_sprint: [{ id: 1, state: 'closed' }] }).values, false)
})

test('nextPart: appends Part 2, or bumps an existing Part N', () => {
  assert.equal(nextPart('Event banner'), 'Event banner - Part 2')
  assert.equal(nextPart('Event banner - Part 2'), 'Event banner - Part 3')
  assert.equal(nextPart('Event banner -part 9 '), 'Event banner - Part 10')
  assert.equal(nextPart('Part 3 of the plan'), 'Part 3 of the plan - Part 2')
})

test('historyRows: newest first, capitalized fields, old and new text', () => {
  const item = (field, fromString, to) => ({ field, fromString, toString: to })
  const rows = historyRows([
    { id: '1', created: '2026-12-01T10:00:00.000+0700', author: { displayName: 'Ann' }, items: [item('status', 'Open', 'Done')] },
    { id: '2', created: '2026-12-02T10:00:00.000+0700', author: null, items: [item('assignee', null, 'Bo'), { field: 'labels', from: 'x' }] },
  ])
  assert.deepEqual(rows.map((r) => r.id), ['2', '1'])
  assert.deepEqual(rows[1].items, [{ field: 'Status', from: 'Open', to: 'Done' }])
  // No toString key at all: empty, not the object's own method.
  assert.deepEqual(rows[0].items, [{ field: 'Assignee', from: '', to: 'Bo' }, { field: 'Labels', from: 'x', to: '' }])
})

test('textareasAsAdf: typed text in paragraph fields becomes a document, the rest stays', () => {
  const meta = [{ fieldId: 'cf_notes', schema: { type: 'string', custom: 'x:textarea' } },
    { fieldId: 'cf_line', schema: { type: 'string', custom: 'x:textfield' } }]
  const doc = { type: 'doc', version: 1, content: [] }
  assert.deepEqual(textareasAsAdf(meta, { cf_notes: 'hi', cf_line: 'one', other: doc, summary: 'S' }), {
    cf_notes: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] },
    cf_line: 'one', other: doc, summary: 'S',
  })
})
