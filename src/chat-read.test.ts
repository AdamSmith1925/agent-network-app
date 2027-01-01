import assert from 'node:assert/strict';
import { canReadOnInteraction } from './chat-read';
import { initialUnreadState } from './unread-ledger';
import type { UnreadCountSource } from './agent-unread-counts';

const time = '2027-01-01 09:00:00';
const next = '2027-01-01 09:01:00';
const rows = [{ created_at: time, completed_at: next, result: 'done' }];
const snap: UnreadCountSource = {
  ledger: { ...initialUnreadState(), open: 'A', renderedToLatest: true },
  serverBody: { unread_by_agent: { A: 1, B: 2 }, messages: [{ from_session: 'A', created_at: next }] },
  replyRows: [], replyUsername: 'user', replyWatermarks: {},
};
assert.ok(canReadOnInteraction(snap, 'A', rows, 0), 'a new reply on the same task can be read');
assert.ok(!canReadOnInteraction(snap, 'B', rows, 0), 'another open agent');
assert.ok(!canReadOnInteraction(snap, 'A', rows, 40), 'reading history below the jump-pill threshold');
assert.ok(!canReadOnInteraction(snap, 'A', [], 0), 'empty or filtered chat');
assert.ok(!canReadOnInteraction(snap, 'A', [{ created_at: time }], 0), 'sidebar ahead of chat');
assert.ok(!canReadOnInteraction(snap, 'A', [{ created_at: next, _localId: 'draft' }], 0), 'local echo');
assert.ok(!canReadOnInteraction({ ...snap, ledger: { ...snap.ledger, foreground: false } }, 'A', rows, 0), 'background');
assert.ok(!canReadOnInteraction({ ...snap, serverBody: { unread_by_agent: { B: 1 } } }, 'A', rows, 0), 'no badge for A');
const legacy = { ...snap, serverBody: null, replyRows: [{ id: 'reply', from_alias: 'A', to_alias: 'user', created_at: next }] };
assert.ok(canReadOnInteraction(legacy, 'A', rows, 0), 'legacy reply');
assert.ok(!canReadOnInteraction({ ...legacy, replyWatermarks: { A: next } }, 'A', rows, 0), 'legacy reply already seen');
assert.ok(canReadOnInteraction({ ...snap, serverBody: null, ledger: { ...snap.ledger, counts: { A: 1 } } }, 'A', rows, 0), 'local ledger');
console.log('Active chat unread checks passed');
