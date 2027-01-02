import type { Requirement } from './requirements-model';
import { applyFilter, type BoardFilter } from './task-board-model';

export const archiveViews = ['all', 'active', 'archived'] as const;
export type ArchiveView = typeof archiveViews[number];
export type Coverage = 'ready' | 'loading' | 'failed' | 'partial';

export function taskListSnapshot(matches: readonly Requirement[], filter: BoardFilter, view: ArchiveView, coverage: Coverage) {
  // The same id can occur on a page boundary or move between the two reads.
  const unique = [...new Map(matches.map(row => [row.id, row])).values()];
  const filtered = applyFilter(unique, filter);
  const archived = filtered.filter(row => row.archived).length;
  const counts = { all: filtered.length, active: filtered.length - archived, archived };
  const rows = view === 'all' ? unique : unique.filter(row => !!row.archived === (view === 'archived'));
  // Changing an assignee replaces owner/participant, but keeps every other constraint.
  const byOwner = applyFilter(rows, { ...filter, owners: [], participant: '' });
  return { rows, counts, coverage, byOwner };
}

export type TaskListSnapshot = ReturnType<typeof taskListSnapshot>;

export function visibleStatusCounts(rows: readonly Requirement[]) {
  const distribution = { pool: 0, doing: 0, done: 0, abandoned: 0, archived: 0 };
  for (const row of rows) distribution[row.archived ? 'archived' : row.column]++;
  return distribution;
}

export const toggleArchiveView = (view: ArchiveView): ArchiveView => view === 'active' ? 'all' : 'active';

export function archiveCount(snapshot: TaskListSnapshot | null, view: ArchiveView): string {
  if (!snapshot || (view !== 'active' && snapshot.coverage === 'loading')) return '…';
  if (snapshot.coverage === 'failed' && view !== 'active') return '—';
  return String(snapshot.counts[view]) + (snapshot.coverage === 'partial' ? '+' : '');
}
