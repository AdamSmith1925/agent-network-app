import assert from 'node:assert/strict';
import { applyFilter, EMPTY_FILTER } from './task-board-model';
import { archiveCount, archiveViews, taskListSnapshot, toggleArchiveView, visibleStatusCounts } from './task-list-archive';
import { enterTaskScope, openTaskArchive, patchTaskBoard, subscribeTaskBoard, taskBoardState } from './task-board-store';
import { listArchivedRequirements, listRequirementsFull } from './requirements-hub';
import { type Requirement } from './requirements-model';
import { setLanguagePreference, t } from './i18n';
import './i18n-tasks';

const make = (id: string, archived = false): Requirement => ({
  id, name: id, due: '', createdAt: '2026-12-01', column: 'doing', priority: 'normal', assignee: '', archived,
  projectId: 'p', agentOwner: { kind: 'node', id: 'a' },
});
const active = Array.from({ length: 23 }, (_, i) => make(String(i)));
const old = make('old', true);
const rows = [...active, active[0], old, old];
for (const view of archiveViews) {
  const s = taskListSnapshot(rows, EMPTY_FILTER, view, 'ready');
  assert.deepEqual(s.counts, { all: 24, active: 23, archived: 1 });
  assert.equal(s.rows.length, s.counts[view]);
  assert.equal(visibleStatusCounts(s.rows).doing, view === 'archived' ? 0 : 23);
}
const again = taskListSnapshot([...rows, make('0', true)], EMPTY_FILTER, 'all', 'ready');
assert.deepEqual(again.counts, { all: 24, active: 22, archived: 2 });
const filter = { ...EMPTY_FILTER, project: 'p', owners: ['node:a'] };
const subset = taskListSnapshot([old, { ...make('b'), projectId: null }, { ...make('c'), agentOwner: null }], filter, 'archived', 'ready');
assert.equal(applyFilter(subset.rows, filter).length, 1);
assert.equal(subset.counts.active, 0);
assert.equal(toggleArchiveView('all'), 'active');
assert.equal(toggleArchiveView('archived'), 'active');
assert.equal(toggleArchiveView('active'), 'all');
for (const [coverage, label] of [['loading', '…'], ['failed', '—'], ['partial', '0+'], ['ready', '0']] as const) {
  assert.equal(archiveCount(taskListSnapshot([], EMPTY_FILTER, 'active', coverage), 'archived'), label);
}
for (const lang of ['en', 'zh'] as const) {
  setLanguagePreference(lang);
  for (const key of [...archiveViews, 'hidden', 'failed', 'noProject', 'agentRatio']) {
    assert.notEqual(t('taskList.' + key), 'taskList.' + key);
  }
}
// A non-list shortcut is an explicit navigation. Do not let an empty "Unassigned" filter hide the archive.
enterTaskScope('legacy');
openTaskArchive();
assert.equal(taskBoardState().section, 'board');
for (const section of ['board', 'gantt', 'calendar', 'dashboard', 'activity', 'doc', 'dispatch'] as const) {
  const filter = { ...EMPTY_FILTER, owners: ['none'], participant: 'user:me', project: 'p', tag: 'urgent' };
  const search = { q: 'release', archived: false };
  patchTaskBoard('legacy', { capabilities: ['archived'], section, filter, search });
  let updates = 0;
  const off = subscribeTaskBoard(() => updates++);
  openTaskArchive();
  off();
  assert.equal(updates, 1);
  const state = taskBoardState();
  assert.equal(state.section, 'list');
  assert.equal(state.archiveView, 'archived');
  assert.deepEqual(state.filter, { ...filter, owners: [], participant: '' });
  assert.deepEqual(state.search, search);
}
enterTaskScope('another account');
assert.equal(taskBoardState().archiveView, 'active');

const cfg = { serverUrl: 'https://fixture.invalid', networkId: 'sample', token: 'fixture' };
const original = globalThis.fetch;
try {
  const urls: URL[] = [];
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    urls.push(url);
    assert.equal(url.searchParams.get('network_id'), 'sample');
    const cursor = url.searchParams.get('cursor');
    return Response.json(cursor
      ? { requirements: [make('a'), { ...make('b'), viewer_can: { edit: false } }], has_more: false }
      : { requirements: [make('a')], next_cursor: 'next & page', has_more: true });
  };
  const archive = await listArchivedRequirements(cfg);
  assert.equal(archive.rows.length, 2);
  assert.ok(archive.rows.every(row => row.archived));
  assert.ok(archive.rows[1].readOnly);
  assert.equal(urls[1].searchParams.get('cursor'), 'next & page');
  assert.ok(urls.every(u => u.searchParams.get('archived') === 'true'));
  const list = await listRequirementsFull(cfg, { allPages: true, summary: true });
  assert.equal(list.rows.length, 2);
  assert.equal(list.truncated, false);
  assert.equal(urls[3].searchParams.get('view'), 'summary');
  globalThis.fetch = async () => Response.json({ requirements: [], next_cursor: 'loop', has_more: true });
  assert.equal((await listArchivedRequirements(cfg)).truncated, true);
  globalThis.fetch = async () => Response.json({ error: 'denied' }, { status: 403 });
  await assert.rejects(listArchivedRequirements(cfg));
  globalThis.fetch = async () => Response.json({ ok: false });
  await assert.rejects(listArchivedRequirements(cfg));
} finally { globalThis.fetch = original; }
console.log('PASS list views, status counts, filters, i18n, bounded paging, read-only and failed reads');
