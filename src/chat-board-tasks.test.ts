import assert from 'node:assert/strict';
import { listChatBoardCards } from './requirements-hub';
import { setLanguagePreference, t } from './i18n';
import './i18n-chat-only-me';

const cfg = { serverUrl: 'https://fixture.invalid', networkId: 'sample', token: 'fixture' };
const owner = { kind: 'user', id: 'u' };
const agent_owner = { kind: 'node', id: 'a' };
const card = (id: string, column = 'done') => ({ id, name: 'same title', column, owner, agent_owner, participants: [] });
const original = globalThis.fetch;
const read = () => listChatBoardCards(cfg, 'u', 'a');
try {
  let reads = 0;
  globalThis.fetch = async (input, init) => {
    reads++;
    const u = new URL(String(input));
    assert.equal(init?.method || 'GET', 'GET');
    assert.equal(u.pathname, '/api/requirements');
    assert.equal(u.searchParams.get('network_id'), cfg.networkId);
    assert.equal(u.searchParams.get('owner'), 'user:u');
    assert.equal(u.searchParams.get('agent_owner'), 'node:a');
    assert.equal(u.searchParams.get('view'), 'summary');
    if (u.searchParams.get('cursor')) {
      assert.equal(u.searchParams.get('cursor'), 'c +1');
      return Response.json({ requirements: [card('b'), card('c'), card('d'), card('e')] });
    }
    return Response.json({ has_more: true, next_cursor: 'c +1', requirements: [
      card('a', 'doing'), card('b', 'doing'), card('invalid', 'bogus'),
      { ...card('hidden'), archived: true }, { ...card('foreign'), network_id: 'other' },
      { ...card('peer'), owner: { ...owner, id: 'other' } },
      { ...card('wrong-kind'), owner: { kind: 'node', id: 'u' } },
      { ...card('other'), agent_owner: { ...agent_owner, id: 'another' } },
      { ...card('legacy'), agent_owner: null, assignee: 'a' },
    ] });
  };
  await listChatBoardCards(cfg, '', 'a');
  await listChatBoardCards(cfg, 'u', '');
  await listChatBoardCards({ ...cfg, networkId: '' }, 'u', 'a');
  assert.equal(reads, 0);
  const result = await read();
  assert.equal(reads, 2);
  assert.equal(result.truncated, false);
  assert.deepEqual(result.rows.map(r => [r.id, r.column]), [
    ['a', 'doing'], ['b', 'done'], ['c', 'done'], ['d', 'done'], ['e', 'done'],
  ]);
  globalThis.fetch = async () => Response.json({ requirements: [card('b', 'doing')], has_more: true });
  const reopened = await read();
  assert.equal(reopened.rows[0].column, 'doing');
  assert.equal(reopened.truncated, true);
  globalThis.fetch = async () => Response.json({ network_id: 'other', requirements: [card('b')] });
  await assert.rejects(read());
  globalThis.fetch = async () => Response.json({ ok: false, requirements: [] });
  await assert.rejects(read());
  globalThis.fetch = async () => Response.json({}, { status: 403 });
  await assert.rejects(read());
} finally { globalThis.fetch = original; }
for (const locale of ['zh', 'en'] as const) {
  setLanguagePreference(locale);
  assert.equal(t('chat.myTasks.replied'), locale === 'zh' ? '已回复' : 'Replied');
  assert.notEqual(t('chat.myTasks.done'), t('chat.myTasks.board.done'));
}
console.log('PASS chat board scope, paging, status and error handling');
