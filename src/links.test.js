import { test } from 'node:test'
import assert from 'node:assert/strict'
import { issueKeyFromUrl, parseInput, assetUrl, keyLabel } from './links.js'

test('issueKeyFromUrl', () => {
  const B = 'https://gdncomm.atlassian.net'
  assert.equal(issueKeyFromUrl(`${B}/browse/ULP-123`), 'ULP-123')
  assert.equal(issueKeyFromUrl(`${B}/browse/ULP-123?focusedCommentId=1`), 'ULP-123')
  assert.equal(issueKeyFromUrl(`${B}/browse/ULP-123/`), 'ULP-123')
  assert.equal(
    issueKeyFromUrl(`${B}/jira/software/c/projects/ULP/boards/1?selectedIssue=ULP-9&x=1`),
    'ULP-9',
  )
  assert.equal(issueKeyFromUrl(`${B}/jira/software/c/projects/ULP/issues/ULP-77`), 'ULP-77')
  assert.equal(
    issueKeyFromUrl('bjir://open?url=' + encodeURIComponent(`${B}/browse/ROME-4`)),
    'ROME-4',
  )
  assert.equal(issueKeyFromUrl(`${B}/wiki/spaces/ULP/pages/1`), null)
  assert.equal(issueKeyFromUrl(`${B}/jira/software/c/projects/ULP/boards/1`), null)
  assert.equal(issueKeyFromUrl('https://other.atlassian.net/browse/ULP-1'), null)
  assert.equal(issueKeyFromUrl('not a url'), null)
  assert.equal(issueKeyFromUrl('bjir://open'), null)
})

test('parseInput', () => {
  assert.deepEqual(parseInput(' ulp-12 '), { view: 'issue', key: 'ULP-12' })
  assert.deepEqual(parseInput('https://gdncomm.atlassian.net/browse/ULP-5'), {
    view: 'issue',
    key: 'ULP-5',
  })
  assert.deepEqual(parseInput('project = ULP'), { view: 'search', jql: 'project = ULP' })
  assert.deepEqual(parseInput('status in (Done)'), { view: 'search', jql: 'status in (Done)' })
  assert.deepEqual(parseInput('assignee is EMPTY'), { view: 'search', jql: 'assignee is EMPTY' })
  assert.deepEqual(parseInput('login and logout'), {
    view: 'search',
    jql: 'text ~ "login and logout" ORDER BY updated DESC',
    text: 'login and logout',
  })
  assert.equal(parseInput('say "hi"').jql, 'text ~ "say \\"hi\\"" ORDER BY updated DESC')
  assert.equal(parseInput('   '), null)
  assert.deepEqual(parseInput(' Backlog '), { view: 'backlog' })
})

test('assetUrl', () => {
  assert.equal(
    assetUrl('https://gdncomm.atlassian.net/rest/api/3/attachment/content/1'),
    'jira://localhost/rest/api/3/attachment/content/1',
  )
  assert.equal(assetUrl('/images/icons/x.png'), 'jira://localhost/images/icons/x.png')
  assert.equal(assetUrl('https://avatar.example.com/a.png'), 'https://avatar.example.com/a.png')
  assert.equal(assetUrl('//cdn.example.com/a.png'), '//cdn.example.com/a.png')
})

test('keyLabel: Mac labels as they read on Windows', () => {
  assert.equal(keyLabel('⌘K', false), '⌘K')
  assert.equal(keyLabel('⌘K', true), 'Ctrl+K')
  assert.equal(keyLabel('Add a comment… ⌘↩ to send', true), 'Add a comment… Ctrl+Enter to send')
})
