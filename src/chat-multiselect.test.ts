// Unit tests & source contracts for per-message ChatScreen multi-select and Escape exit (#89).
import { readFileSync } from 'node:fs';
import {
  collectSelectedMessages,
  deleteSelectedMessageParts,
  hasSelectedReply,
  hasSelectedSent,
  initialSelectionKey,
  parseSelectionKey,
  selectionKey,
  shouldExitSelectionOnEscape,
  toggleSelectionKey,
  type MultiselectRowLike,
} from './chat-multiselect';

let pass = 0;
let total = 0;
const ck = (name: string, ok: boolean) => {
  total++;
  if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}`);
};

interface DemoRow extends MultiselectRowLike {
  task_id?: string;
  _localId?: string;
  from_name?: string;
  content?: string;
  result?: string;
  reply?: string;
  recalled?: boolean;
}

const isRecalled = (r: DemoRow) => Boolean(r.recalled);

// 1. Key encoding/decoding (including keys with colons)
ck('selectionKey & parseSelectionKey encode/decode sent and reply parts safely', (() => {
  const s = selectionKey('t_123', 'sent');
  const r = selectionKey('local:abc:1', 'reply');
  const ps = parseSelectionKey(s);
  const pr = parseSelectionKey(r);
  return s === 't_123:sent'
    && r === 'local:abc:1:reply'
    && ps?.messageKey === 't_123' && ps.part === 'sent'
    && pr?.messageKey === 'local:abc:1' && pr.part === 'reply'
    && parseSelectionKey('t_123') === null
    && parseSelectionKey(':sent') === null
    && parseSelectionKey('t_123:other') === null
    && selectionKey('', 'sent') === '';
})());

// 2. Initial selection key when entering multi-select from menu / long-press
ck('initialSelectionKey preserves exact clicked bubble (own sent vs agent reply vs proactive)',
  initialSelectionKey({ task_id: 't1', content: 'hi', result: 'hello' }, 'sent') === 't1:sent'
  && initialSelectionKey({ task_id: 't1', content: 'hi', result: 'hello' }, 'reply') === 't1:reply'
  && initialSelectionKey({ task_id: 't2', _proactive: true, reply: 'ping' }, undefined) === 't2:reply'
  && initialSelectionKey({ task_id: 't2', _proactive: true, reply: 'ping' }, 'sent') === 't2:reply'
  && initialSelectionKey({ task_id: 't3', content: 'yo' }, undefined) === 't3:sent');

// 3. Single-click toggle across multiple independent messages (own + agent + multiple turns)
ck('toggleSelectionKey supports selecting own message, agent reply, multiple messages, and deselecting', (() => {
  let keys: string[] = [];
  keys = toggleSelectionKey(keys, 't1:sent');
  keys = toggleSelectionKey(keys, 't1:reply');
  keys = toggleSelectionKey(keys, 't2:sent');
  const afterSelect3 = keys.join(',');
  keys = toggleSelectionKey(keys, 't1:reply'); // deselect agent reply, keep own messages
  const afterDeselect = keys.join(',');
  keys = toggleSelectionKey(keys, ''); // ignore blank
  return afterSelect3 === 't1:sent,t1:reply,t2:sent' && afterDeselect === 't1:sent,t2:sent' && keys.length === 2;
})());

// 4. Chronological collection for forwarding (newest-first messages -> oldest-first output, sent before reply)
const rowsNewestFirst: DemoRow[] = [
  { task_id: 't3', _proactive: true, reply: '主动提醒' },
  { task_id: 't2', from_name: 'anet001', content: '第二问', result: '第二答' },
  { task_id: 't1', from_name: 'anet001', content: '第一问', result: '第一答' },
  { task_id: 't0', from_name: 'anet001', content: '已撤回', recalled: true },
];

const resolvers = {
  isRecalled,
  sentMeta: (r: DemoRow) => ({ author: r.from_name || 'me', text: r.content || '' }),
  replyMeta: (r: DemoRow) => ({ author: '客户端鸽', text: r.result ?? r.reply ?? '' }),
};

ck('collectSelectedMessages supports selecting ONLY own messages', (() => {
  const picked = collectSelectedMessages(rowsNewestFirst, ['t2:sent', 't1:sent'], resolvers);
  return picked.length === 2
    && picked[0].kind === 'sent' && picked[0].text === '第一问' && picked[0].author === 'anet001'
    && picked[1].kind === 'sent' && picked[1].text === '第二问' && picked[1].author === 'anet001';
})());

ck('collectSelectedMessages supports mixing own messages, agent replies, and proactive messages in chronological order', (() => {
  const picked = collectSelectedMessages(
    rowsNewestFirst,
    ['t3:reply', 't1:reply', 't2:sent', 't1:sent', 't0:sent'],
    resolvers,
  );
  return picked.length === 4
    && picked.map(p => `${p.kind}:${p.text}`).join('|') === 'sent:第一问|reply:第一答|sent:第二问|reply:主动提醒'
    && picked[1].author === '客户端鸽'
    && picked[3].author === '客户端鸽';
})());

// 5. Per-part deletion semantics
ck('deleteSelectedMessageParts deletes only selected reply half when sent half is unselected', (() => {
  const next = deleteSelectedMessageParts(rowsNewestFirst, ['t1:reply'], isRecalled);
  const t1 = next.find(r => r.task_id === 't1');
  return next.length === rowsNewestFirst.length
    && t1?.content === '第一问'
    && t1?.result === undefined
    && t1?.reply === undefined
    && hasSelectedSent(t1!, isRecalled)
    && !hasSelectedReply(t1!, isRecalled);
})());

ck('deleteSelectedMessageParts hides only selected sent half when reply half is unselected', (() => {
  const next = deleteSelectedMessageParts(rowsNewestFirst, ['t2:sent'], isRecalled);
  const t2 = next.find(r => r.task_id === 't2');
  return next.length === rowsNewestFirst.length
    && t2?._hideSent === true
    && !t2?._proactive
    && t2?.result === '第二答'
    && !hasSelectedSent(t2!, isRecalled)
    && hasSelectedReply(t2!, isRecalled);
})());

ck('deleteSelectedMessageParts drops entire row when both halves (or sole half) are selected', (() => {
  const next = deleteSelectedMessageParts(rowsNewestFirst, ['t1:sent', 't1:reply', 't3:reply'], isRecalled);
  return next.length === 2
    && !next.some(r => r.task_id === 't1')
    && !next.some(r => r.task_id === 't3')
    && next.some(r => r.task_id === 't2');
})());

// 6. Escape key exit decision
ck('shouldExitSelectionOnEscape exits on Escape/Esc only when selectionMode is active and unobstructed',
  shouldExitSelectionOnEscape({ selectionMode: true, key: 'Escape', hasBlockingOverlay: false }) === true
  && shouldExitSelectionOnEscape({ selectionMode: true, key: 'Esc', hasBlockingOverlay: false }) === true
  && shouldExitSelectionOnEscape({ selectionMode: false, key: 'Escape', hasBlockingOverlay: false }) === false
  && shouldExitSelectionOnEscape({ selectionMode: true, key: 'Enter', hasBlockingOverlay: false }) === false
  && shouldExitSelectionOnEscape({ selectionMode: true, key: 'Escape', defaultPrevented: true, hasBlockingOverlay: false }) === false
  && shouldExitSelectionOnEscape({ selectionMode: true, key: 'Escape', isComposing: true, hasBlockingOverlay: false }) === false
  && shouldExitSelectionOnEscape({ selectionMode: true, key: 'Escape', hasBlockingOverlay: true }) === false);

// 7. Source wiring contracts in ChatScreen.tsx
const chatSrc = readFileSync(new URL('./ChatScreen.tsx', import.meta.url), 'utf8');

ck('ChatScreen renders independent per-message selection circles on sent, foreign, and reply rows with single-click toggle',
  chatSrc.includes("wrapSelectableRow('sent'")
  && chatSrc.includes("wrapSelectableRow('reply'")
  && chatSrc.includes('testID={`chat-select-row-${selKey}`}')
  && chatSrc.includes('testID={`chat-select-circle-${selKey}`}')
  && chatSrc.includes('accessibilityRole="checkbox"')
  && chatSrc.includes('onPress={() => toggleSelected(selKey)}'));

ck('ChatScreen exits selectionMode on Escape and fixes openForwardPicker batch reply detection',
  chatSrc.includes('shouldExitSelectionOnEscape({')
  && chatSrc.includes('exitSelectionMode();')
  && chatSrc.includes("const forwardingReply = (batch ?? [selection]).some(sel => sel.kind === 'reply');")
  && chatSrc.includes('initialSelectionKey(selection.item, selection.part ?? selection.kind)'));

console.log(`\nchat multiselect: ${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
