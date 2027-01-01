import { readFileSync } from 'node:fs';
import {
  applyLocalRecalledOverlay,
  canReeditMessage,
  executeRecallWithPriority,
  hydrateLocalRecalledTasks,
  isRecalledTask,
  localRecallScopeKey,
  markTaskRecalled,
  readLocalRecalledTasksSync,
  recallEligibility,
  recordLocalRecalledTask,
  reeditContentOf,
  resetLocalRecalledMemoryForTest,
  shouldInterruptTaskOnRecall,
  unrecordLocalRecalledTask,
  type LocalRecallKvStore,
  type RecallableChatRow,
} from './message-recall';
import { messageMenuGroups, messageMenuKeys } from './message-menu-model';
import { selectMenuItems } from './message-select-model';
import { setLanguagePreference, t as translate } from './i18n';
import './i18n-chat';

let p = 0, t = 0;
const ck = (name: string, ok: boolean) => { t++; if (ok) p++; console.log(`${ok ? '✓' : '✗'} ${name}`); };

async function run() {
  ck('isRecalledTask reads meta object and meta_json string',
    isRecalledTask({ meta: { recalled: true } })
    && isRecalledTask({ meta_json: '{"recalled":true,"recalled_at":"2026-11-25T00:00:00Z"}' })
    && !isRecalledTask({ meta_json: '{"recalled":false}' })
    && !isRecalledTask({}));

  ck('queued own sent task is recallable without interrupt', (() => {
    const r = recallEligibility({ item: { task_id: 't1', status: 'delivered', content: 'hi' }, kind: 'sent', isMine: true, canInterrupt: false });
    return r.allowed && !r.needsInterrupt;
  })());

  ck('running/consumed own sent task is ALWAYS recallable with user priority even when canInterrupt=false', (() => {
    const runningNoInt = recallEligibility({ item: { task_id: 't2', status: 'running', content: 'hi' }, kind: 'sent', isMine: true, canInterrupt: false });
    const runningWithInt = recallEligibility({ item: { task_id: 't2', status: 'running', content: 'hi' }, kind: 'sent', isMine: true, canInterrupt: true });
    const consumedNoInt = recallEligibility({
      item: { task_id: 't2b', status: 'acked', content: 'hi', consumed_at: '2026-11-25T00:00:00Z' },
      kind: 'sent',
      isMine: true,
      canInterrupt: false,
    });
    return runningNoInt.allowed && runningNoInt.needsInterrupt
      && runningWithInt.allowed && runningWithInt.needsInterrupt
      && consumedNoInt.allowed && consumedNoInt.needsInterrupt;
  })());

  ck('replied, reply bubble, local echo, or already recalled are not eligible for plain recall',
    !recallEligibility({ item: { task_id: 't3', status: 'replied', result: 'ok' }, kind: 'sent', isMine: true, canInterrupt: true }).allowed
    && !recallEligibility({ item: { task_id: 't4', status: 'delivered' }, kind: 'reply', isMine: true, canInterrupt: true }).allowed
    && !recallEligibility({ item: { task_id: 't5', status: 'delivered', _localId: 'loc1' }, kind: 'sent', isMine: true, canInterrupt: true }).allowed
    && !recallEligibility({ item: { task_id: 't6', status: 'cancelled', meta_json: '{"recalled":true}' }, kind: 'sent', isMine: true, canInterrupt: true }).allowed
    && !recallEligibility({ item: { task_id: 't7', status: 'delivered' }, kind: 'sent', isMine: false, canInterrupt: true }).allowed);

  ck('shouldInterruptTaskOnRecall targets running/active task without disturbing unrelated newer task on old replied message',
    shouldInterruptTaskOnRecall({ item: { task_id: 't1', status: 'running' } })
    && shouldInterruptTaskOnRecall({ item: { task_id: 't1', status: 'delivered' }, activeExecutingTaskId: 't1', latestWaitingTaskId: 't1' })
    && shouldInterruptTaskOnRecall({ item: { task_id: 't1', status: 'delivered' }, activeExecutingTaskId: null, latestWaitingTaskId: 't1' })
    && !shouldInterruptTaskOnRecall({ item: { task_id: 't2', status: 'delivered' }, activeExecutingTaskId: 't1', latestWaitingTaskId: 't2' })
    && !shouldInterruptTaskOnRecall({ item: { task_id: 't0', status: 'replied', result: 'done' }, activeExecutingTaskId: 't1', latestWaitingTaskId: 't1' }));

  ck('markTaskRecalled preserves existing metadata, clears result/reply, and marks cancelled + recalled', (() => {
    const marked = markTaskRecalled(
      { task_id: 't1', status: 'replied', result: 'agent answer', reply: 'agent reply', meta_json: '{"client_request_id":"c1"}' },
      '2026-11-25T00:00:00Z',
    );
    const parsed = JSON.parse(marked.meta_json!);
    return marked.status === 'cancelled'
      && marked.result === undefined
      && marked.reply === undefined
      && parsed.recalled === true
      && parsed.client_request_id === 'c1'
      && isRecalledTask(marked);
  })());

  ck('executeRecallWithPriority fires recall before awaiting interrupt (user priority over hanging/failing interrupt)', await (async () => {
    const order: string[] = [];
    let releaseInterrupt!: () => void;
    const interruptPending = new Promise<void>(resolve => { releaseInterrupt = resolve; });
    const outcome = await executeRecallWithPriority({
      needsInterrupt: true,
      allowTerminalFallback: true,
      allowUnsupportedFallback: true,
      recall: async () => {
        order.push('recall_start');
        return { ok: true, recalledAt: '2026-11-25T01:02:03Z' };
      },
      interrupt: async () => {
        order.push('interrupt_start');
        await interruptPending;
      },
    });
    releaseInterrupt();
    return outcome.ok && outcome.serverRecalled && outcome.recalledAt === '2026-11-25T01:02:03Z' && order[0] === 'recall_start';
  })());

  ck('executeRecallWithPriority treats already_terminal race as local success when allowTerminalFallback=true, and rolls back 403 forbidden', await (async () => {
    let interrupted = false;
    const raced = await executeRecallWithPriority({
      needsInterrupt: false,
      allowTerminalFallback: true,
      allowUnsupportedFallback: true,
      recall: async () => ({ ok: false, reason: 'already_terminal' }),
      interrupt: async () => { interrupted = true; },
    });
    const forbidden = await executeRecallWithPriority({
      needsInterrupt: false,
      allowTerminalFallback: true,
      allowUnsupportedFallback: true,
      recall: async () => ({ ok: false, reason: 'forbidden' }),
    });
    const unsupportedPlain = await executeRecallWithPriority({
      needsInterrupt: false,
      allowTerminalFallback: true,
      allowUnsupportedFallback: false,
      recall: async () => ({ ok: false, reason: 'unsupported' }),
    });
    const interruptedAfterRecallErr = await executeRecallWithPriority({
      needsInterrupt: true,
      allowTerminalFallback: true,
      allowUnsupportedFallback: false,
      recall: async () => ({ ok: false, reason: 'failed' }),
      interrupt: async () => true,
    });
    const interruptAlsoFailed = await executeRecallWithPriority({
      needsInterrupt: true,
      allowTerminalFallback: true,
      allowUnsupportedFallback: false,
      recall: async () => ({ ok: false, reason: 'failed' }),
      interrupt: async () => false,
    });
    return raced.ok && raced.fallbackLocal && !raced.serverRecalled && !interrupted
      && !forbidden.ok && forbidden.reason === 'forbidden' && forbidden.rollback
      && !unsupportedPlain.ok && unsupportedPlain.reason === 'unsupported' && unsupportedPlain.rollback
      && interruptedAfterRecallErr.ok && interruptedAfterRecallErr.fallbackLocal && !interruptedAfterRecallErr.serverRecalled
      && !interruptAlsoFailed.ok && interruptAlsoFailed.reason === 'failed' && interruptAlsoFailed.rollback;
  })());

  ck('scoped local recalled store survives poll overlay, isolates accounts/chats, hydrates and rolls back cleanly', await (async () => {
    resetLocalRecalledMemoryForTest();
    const backing = new Map<string, string>();
    const store: LocalRecallKvStore = {
      getItem: k => backing.get(k) ?? null,
      setItem: (k, v) => { backing.set(k, v); },
    };
    const scopeA = localRecallScopeKey({ profileId: 'p1', networkId: 'n1' }, 'agent-a');
    const scopeB = localRecallScopeKey({ profileId: 'p1', networkId: 'n1' }, 'agent-b');
    await recordLocalRecalledTask(scopeA, 'task_replied_1', '2026-11-25T10:00:00Z', store);

    const polled: RecallableChatRow[] = [
      { task_id: 'task_replied_1', status: 'replied', content: 'old question', result: 'old answer' },
      { task_id: 'task_keep_2', status: 'replied', content: 'keep question', result: 'keep answer' },
    ];
    const overlayA = applyLocalRecalledOverlay(polled, readLocalRecalledTasksSync(scopeA));
    const overlayB = applyLocalRecalledOverlay(polled, readLocalRecalledTasksSync(scopeB));

    resetLocalRecalledMemoryForTest();
    const hydratedA = await hydrateLocalRecalledTasks(scopeA, store);
    const afterHydrate = applyLocalRecalledOverlay(polled, hydratedA);

    await unrecordLocalRecalledTask(scopeA, 'task_replied_1', store);
    const afterRollback = applyLocalRecalledOverlay(polled, readLocalRecalledTasksSync(scopeA));

    return isRecalledTask(overlayA[0]) && overlayA[0].result === undefined && overlayA[0].reply === undefined
      && !isRecalledTask(overlayA[1]) && overlayA[1].result === 'keep answer'
      && !isRecalledTask(overlayB[0]) && overlayB[0].result === 'old answer'
      && isRecalledTask(afterHydrate[0]) && afterHydrate[0].result === undefined
      && !isRecalledTask(afterRollback[0]) && afterRollback[0].result === 'old answer';
  })());

  ck('reeditContentOf strips quote prefix and keeps editable body',
    reeditContentOf('「@通信鸽: 旧消息」\n新的正文内容') === '新的正文内容'
    && reeditContentOf('  直接发的正文  ') === '直接发的正文');

  ck('canReeditMessage allows own sent messages in queued/running/replied/local-echo states',
    canReeditMessage({ item: { task_id: 't1', status: 'delivered', content: 'hi' }, kind: 'sent', isMine: true })
    && canReeditMessage({ item: { task_id: 't2', status: 'running', content: 'working' }, kind: 'sent', isMine: true })
    && canReeditMessage({ item: { task_id: 't3', status: 'replied', content: 'done', result: 'ok' }, kind: 'sent', isMine: true })
    && canReeditMessage({ item: { _localId: 'loc1', status: 'failed', content: 'retry me' }, kind: 'sent', isMine: true })
    && canReeditMessage({ item: { task_id: 't4', status: 'replied', content: '「@助手: 旧」\n新内容' }, kind: 'sent', isMine: true }));

  ck('canReeditMessage rejects replies, foreign senders, proactive, recalled, and empty text',
    !canReeditMessage({ item: { task_id: 't1', status: 'replied', content: 'hi', result: 'reply' }, kind: 'reply', isMine: true, text: 'reply' })
    && !canReeditMessage({ item: { task_id: 't2', status: 'delivered', content: 'hi' }, kind: 'sent', isMine: false })
    && !canReeditMessage({ item: { task_id: 't3', status: 'delivered', content: 'hi', _proactive: true }, kind: 'sent', isMine: true })
    && !canReeditMessage({ item: { task_id: 't4', status: 'cancelled', content: 'hi', meta_json: '{"recalled":true}' }, kind: 'sent', isMine: true })
    && !canReeditMessage({ item: { task_id: 't5', status: 'replied', content: '   ' }, kind: 'sent', isMine: true, text: '   ' }));

  ck('desktop and touch menus include reedit only when hasText & canReedit (and menu phase on touch)',
    JSON.stringify(messageMenuGroups({ hasText: true, canReedit: true })[0].map(i => i.key)) === JSON.stringify(['copy', 'quote', 'reedit'])
    && JSON.stringify(messageMenuGroups({ hasText: true, canReedit: true, canRecall: true })[0].map(i => i.key)) === JSON.stringify(['copy', 'quote', 'reedit', 'recall'])
    && !messageMenuKeys({ hasText: true, canReedit: false }).includes('reedit')
    && !messageMenuKeys({ hasText: false, canReedit: true }).includes('reedit')
    && selectMenuItems({ hasText: true, phase: 'menu', canReedit: true }).some(i => i.key === 'reedit')
    && !selectMenuItems({ hasText: true, phase: 'menu', canReedit: false }).some(i => i.key === 'reedit')
    && !selectMenuItems({ hasText: true, phase: 'select', canReedit: true }).some(i => i.key === 'reedit'));

  setLanguagePreference('zh');
  const menuReeditZh = translate('chat.menu.reedit');
  const selectReeditZh = translate('chat.select.reedit');
  setLanguagePreference('en');
  const reeditEn = [translate('chat.menu.reedit'), translate('chat.select.reedit')];
  setLanguagePreference('zh');
  ck('chat.menu.reedit and chat.select.reedit communicate recall-and-edit in zh and en',
    menuReeditZh === '撤回并编辑' && selectReeditZh === '撤回编辑' && reeditEn.every(s => s === 'Recall & edit'));

  ck('desktop and touch menus include recall only when canRecall=true',
    messageMenuKeys({ hasText: true, canRecall: true }).includes('recall')
    && !messageMenuKeys({ hasText: true, canRecall: false }).includes('recall')
    && selectMenuItems({ hasText: true, phase: 'menu', canRecall: true }).some(i => i.key === 'recall')
    && !selectMenuItems({ hasText: true, phase: 'menu', canRecall: false }).some(i => i.key === 'recall')
    && !selectMenuItems({ hasText: true, phase: 'select', canRecall: true }).some(i => i.key === 'recall'));

  const chatScreen = readFileSync(new URL('./ChatScreen.tsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
  const apiSrc = readFileSync(new URL('./api.ts', import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
  ck('ChatScreen wires recallAndReeditMessage, hides replyRow on recalled tasks, applies local recalled overlay, and uses executeRecallWithPriority',
    chatScreen.includes('recallTask')
    && chatScreen.includes('chat-recalled-row')
    && chatScreen.includes('chat-recalled-reedit')
    && chatScreen.includes('canReedit: canReeditFor(menuFor)')
    && chatScreen.includes("if (key === 'reedit') { setMenuFor(null); void recallAndReeditMessage(selection); return; }")
    && chatScreen.includes("if (key === 'reedit') { void recallAndReeditMessage(selection); return; }")
    && chatScreen.includes('canReedit={canReeditFor(selectFor?.selection)}')
    && chatScreen.includes('{!isRecalledTask(item) && !folded && (item.result || item.reply) ? (')
    && chatScreen.includes('applyLocalRecalledOverlay(')
    && chatScreen.includes('executeRecallWithPriority(')
    && chatScreen.includes('networkId: item.network_id ?? cfg.networkId')
    && apiSrc.includes('opts?: { force?: boolean; networkId?: string | null }')
    && apiSrc.includes('?network_id=${encodeURIComponent(netId)}'));

  console.log(`${p}/${t} passed`);
  process.exit(p === t ? 0 : 1);
}

void run();
