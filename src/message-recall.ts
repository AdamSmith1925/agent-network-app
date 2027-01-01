// #5502 —— 聊天消息撤回与重新编辑纯逻辑（无 RN 依赖，可直接单测）。
import { copyTextOf } from './chat-actions';
import { taskExecutionState } from './task-execution';

export interface RecallableChatRow {
  task_id?: string | null;
  status?: string | null;
  content?: string | null;
  result?: string | null;
  reply?: string | null;
  meta?: unknown;
  meta_json?: string | null;
  _localId?: string;
  _proactive?: boolean;
  runtime_submitted_at?: string | null;
  consumed_at?: string | null;
}

export function parseTaskMetaObject(item?: Pick<RecallableChatRow, 'meta' | 'meta_json'> | null): Record<string, unknown> {
  if (!item) return {};
  if (item.meta && typeof item.meta === 'object' && !Array.isArray(item.meta)) {
    return item.meta as Record<string, unknown>;
  }
  if (typeof item.meta_json === 'string' && item.meta_json.trim()) {
    try {
      const parsed = JSON.parse(item.meta_json);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

export function isRecalledTask(item?: Pick<RecallableChatRow, 'meta' | 'meta_json'> | null): boolean {
  return parseTaskMetaObject(item).recalled === true;
}

export type RecallEligibility =
  | { readonly allowed: true; readonly needsInterrupt: boolean }
  | { readonly allowed: false; readonly reason: string };

const QUEUED_STATUSES = new Set(['created', 'delivered', 'acked', 'queued', 'pending']);
const RUNNING_STATUSES = new Set(['running', 'in_progress', 'started']);
const TERMINAL_STATUSES = new Set(['replied', 'failed', 'expired', 'cancelled']);

export function isTerminalTaskForRecall(item?: RecallableChatRow | null): boolean {
  if (!item) return true;
  if (item.result || item.reply) return true;
  const status = (item.status ?? '').toLowerCase();
  return TERMINAL_STATUSES.has(status);
}

/**
 * 判定一条聊天消息当前是否允许展示并执行「撤回」：
 * - 只能撤回自己发出的、已落 Hub（有 task_id）且尚未回复、尚未撤回的气泡；
 * - 排队中（created/delivered/acked）⇒ 直接原子撤回；
 * - 处理中（running / consumed）⇒ 用户优先级高于思考中的 Agent，不再以 turn_interrupt_capable 拦截，
 *   始终允许立即撤回并并行中断节点当前回合；
 * - 已回复 / 终态 ⇒ 不展示独立「撤回」（可通过「撤回并编辑」同时撤回消息与回复并回填输入框）。
 */
export function recallEligibility(opts: {
  item?: RecallableChatRow | null;
  kind?: 'sent' | 'reply';
  isMine: boolean;
  canInterrupt: boolean;
}): RecallEligibility {
  const { item, kind, isMine } = opts;
  if (!item || kind !== 'sent' || !isMine) return { allowed: false, reason: 'not_own_sent' };
  if (item._proactive || item._localId || !item.task_id) return { allowed: false, reason: 'no_hub_task' };
  if (isRecalledTask(item)) return { allowed: false, reason: 'already_recalled' };
  if (item.result || item.reply) return { allowed: false, reason: 'already_replied' };

  const status = (item.status ?? '').toLowerCase();
  if (TERMINAL_STATUSES.has(status)) {
    return { allowed: false, reason: 'terminal' };
  }
  const execState = taskExecutionState(item as any);
  if (RUNNING_STATUSES.has(status) || execState === 'consumed') {
    return { allowed: true, needsInterrupt: true };
  }
  if (!status || QUEUED_STATUSES.has(status)) {
    return { allowed: true, needsInterrupt: false };
  }
  return { allowed: false, reason: 'unsupported_status' };
}

/**
 * 判断撤回或撤回编辑某条任务时，是否需要并行触发节点中断：
 * - 已回复/终态历史消息绝不中断，避免误伤 Agent 当前正在执行的其他新任务；
 * - running / consumed、或正是当前执行中任务、或无其他执行中任务且正是唯一等待中任务 ⇒ 并行中断，用户优先。
 */
export function shouldInterruptTaskOnRecall(opts: {
  item?: RecallableChatRow | null;
  activeExecutingTaskId?: string | null;
  latestWaitingTaskId?: string | null;
}): boolean {
  const { item, activeExecutingTaskId, latestWaitingTaskId } = opts;
  if (!item || !item.task_id || isTerminalTaskForRecall(item)) return false;
  const status = (item.status ?? '').toLowerCase();
  const execState = taskExecutionState(item as any);
  if (RUNNING_STATUSES.has(status) || execState === 'consumed') return true;
  if (activeExecutingTaskId && item.task_id === activeExecutingTaskId) return true;
  if (!activeExecutingTaskId && latestWaitingTaskId && item.task_id === latestWaitingTaskId) return true;
  return false;
}

/** 撤回成功后在本地列表里乐观标记该行（保持现有 meta 字段，同时清除 reply/result 防止回复气泡残留）。 */
export function markTaskRecalled<T extends RecallableChatRow>(item: T, recalledAt?: string | null): T {
  const nextMeta = {
    ...parseTaskMetaObject(item),
    recalled: true,
    recalled_at: recalledAt || new Date().toISOString(),
  };
  return {
    ...item,
    status: 'cancelled',
    result: undefined,
    reply: undefined,
    meta: nextMeta,
    meta_json: JSON.stringify(nextMeta),
  };
}

/** 点「重新编辑 / 撤回并编辑」时填回输入框的文本：剥离可能的引用前缀，保留正文。 */
export function reeditContentOf(content?: string | null): string {
  if (!content) return '';
  const cleaned = copyTextOf(content);
  return cleaned || content.trim();
}

/**
 * 判定一条聊天消息是否允许在右键 / 长按菜单中展示「撤回并编辑」：
 * - 必须是当前用户自己发出的消息气泡（kind === 'sent' && isMine，非 Agent 主动消息、非已撤回占位行）；
 * - 必须包含可回填的非空正文（经 reeditContentOf 提取后非空）；
 * - 无论该消息处于排队、思考处理中、已回复还是本地发送失败态，均允许撤回原消息与回复并将正文回填到输入框。
 */
export function canReeditMessage(opts: {
  item?: RecallableChatRow | null;
  kind?: 'sent' | 'reply';
  isMine: boolean;
  text?: string | null;
}): boolean {
  const { item, kind, isMine, text } = opts;
  if (!item || kind !== 'sent' || !isMine) return false;
  if (item._proactive || isRecalledTask(item)) return false;
  return reeditContentOf(text ?? item.content).length > 0;
}

export type RecallExecutionOutcome =
  | { readonly ok: true; readonly recalledAt: string | null; readonly serverRecalled: boolean; readonly fallbackLocal: boolean }
  | { readonly ok: false; readonly reason: 'forbidden' | 'unsupported' | 'failed'; readonly rollback: boolean };

/**
 * 用户优先撤回调度：
 * 1. 先直接发出原子撤回请求（recall），不再串行等待 interrupt 返回，避免等待中断期间 Agent 跑完触发 409；
 * 2. 若任务正在思考/处理（needsInterrupt），并行触发中断（本地 IPC + Hub control），绝不阻塞或拖垮撤回；
 * 3. 若 Hub 返回 409 already_terminal（已回复任务或毫秒级竞态刚回完），在允许本地兜底时仍按成功收口，
 *    保持页面上的原消息与回复双双撤回且不弹出报错打断用户编辑。
 */
export async function executeRecallWithPriority(opts: {
  needsInterrupt: boolean;
  allowTerminalFallback: boolean;
  allowUnsupportedFallback: boolean;
  allowFailedFallback?: boolean;
  recall: () => Promise<{ ok: boolean; recalledAt?: string | null; reason?: string }>;
  interrupt?: () => Promise<boolean | unknown>;
}): Promise<RecallExecutionOutcome> {
  const recallPromise = opts.recall();
  const interruptPromise = opts.needsInterrupt && opts.interrupt
    ? Promise.resolve().then(() => opts.interrupt!()).catch(() => false)
    : null;
  const res = await recallPromise;
  if (res.ok) {
    void interruptPromise;
    return {
      ok: true,
      recalledAt: typeof res.recalledAt === 'string' ? res.recalledAt : null,
      serverRecalled: true,
      fallbackLocal: false,
    };
  }
  if (res.reason === 'already_terminal' && opts.allowTerminalFallback) {
    void interruptPromise;
    return { ok: true, recalledAt: null, serverRecalled: false, fallbackLocal: true };
  }
  // 若并行中断已成功让 Agent 停止（例如 Agent 回复「已按要求停止。」），撤回目标已实际达成，
  // 绝不回滚并弹出「撤回失败」与实际状态矛盾。
  if (interruptPromise) {
    const interrupted = await interruptPromise;
    if (interrupted === true) {
      return { ok: true, recalledAt: null, serverRecalled: false, fallbackLocal: true };
    }
  }
  if (res.reason === 'forbidden') {
    return { ok: false, reason: 'forbidden', rollback: true };
  }
  if (res.reason === 'unsupported' && opts.allowUnsupportedFallback) {
    return { ok: true, recalledAt: null, serverRecalled: false, fallbackLocal: true };
  }
  if (opts.allowFailedFallback) {
    return { ok: true, recalledAt: null, serverRecalled: false, fallbackLocal: true };
  }
  return {
    ok: false,
    reason: res.reason === 'unsupported' ? 'unsupported' : 'failed',
    rollback: true,
  };
}

// ── 按账号 / 网络 / 会话隔离的本地撤回态持久化（防止 5s 轮询将已撤回消息及其回复复活）────────

const LOCAL_RECALL_STORAGE_PREFIX = 'anet_chat_local_recalled_v1:';
const MAX_LOCAL_RECALLED_PER_SCOPE = 200;
const localRecallMemory = new Map<string, Map<string, string>>();
const EMPTY_RECALLED_MAP: ReadonlyMap<string, string> = new Map();

export interface LocalRecallKvStore {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
}

function normScopePart(value?: string | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function localRecallScopeKey(
  cfg: { profileId?: string; serverUrl?: string; username?: string; networkId?: string },
  alias: string,
): string {
  const account = normScopePart(cfg.profileId)
    ? `profile:${normScopePart(cfg.profileId)}`
    : `server:${normScopePart(cfg.serverUrl).replace(/\/+$/, '')}|${normScopePart(cfg.username)}`;
  return `${account}|net:${normScopePart(cfg.networkId)}|alias:${normScopePart(alias)}`;
}

export function localRecallStorageKey(scope: string): string {
  const safe = scope.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 140);
  return `${LOCAL_RECALL_STORAGE_PREFIX}${safe}`.replace(/[^A-Za-z0-9._-]/g, '_');
}

function parseStoredRecalledEntries(raw: string | null | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (Array.isArray(entry) && typeof entry[0] === 'string' && entry[0].trim()) {
          out.set(entry[0].trim(), typeof entry[1] === 'string' && entry[1] ? entry[1] : new Date(0).toISOString());
        }
      }
    } else if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (k.trim()) out.set(k.trim(), typeof v === 'string' && v ? v : new Date(0).toISOString());
      }
    }
  } catch {
    return out;
  }
  return trimRecalledMap(out);
}

function trimRecalledMap(map: Map<string, string>): Map<string, string> {
  if (map.size <= MAX_LOCAL_RECALLED_PER_SCOPE) return map;
  const entries = Array.from(map.entries());
  return new Map(entries.slice(entries.length - MAX_LOCAL_RECALLED_PER_SCOPE));
}

function serializeRecalledMap(map: ReadonlyMap<string, string>): string {
  return JSON.stringify(Array.from(map.entries()));
}

/** 同步读取当前会话作用域下的本地已撤回任务表（桌面 / Web 首帧零闪烁）。 */
export function readLocalRecalledTasksSync(scope: string): ReadonlyMap<string, string> {
  const existing = localRecallMemory.get(scope);
  if (existing) return existing;
  const key = localRecallStorageKey(scope);
  try {
    if (typeof localStorage !== 'undefined') {
      const parsed = parseStoredRecalledEntries(localStorage.getItem(key));
      localRecallMemory.set(scope, parsed);
      return parsed;
    }
  } catch {
    // ignore storage read failures
  }
  return EMPTY_RECALLED_MAP;
}

/** 异步恢复当前会话作用域下的本地已撤回任务表（移动端文件系统 / 测试存储）。 */
export async function hydrateLocalRecalledTasks(
  scope: string,
  store?: LocalRecallKvStore,
): Promise<ReadonlyMap<string, string>> {
  const key = localRecallStorageKey(scope);
  try {
    const raw = store
      ? await store.getItem(key)
      : (typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null);
    const loaded = parseStoredRecalledEntries(raw);
    const prev = localRecallMemory.get(scope);
    const merged = new Map<string, string>(loaded);
    if (prev) {
      for (const [k, v] of prev.entries()) merged.set(k, v);
    }
    const trimmed = trimRecalledMap(merged);
    localRecallMemory.set(scope, trimmed);
    return trimmed;
  } catch {
    return localRecallMemory.get(scope) ?? EMPTY_RECALLED_MAP;
  }
}

/** 记录一条本地已撤回任务 ID 并持久化。 */
export async function recordLocalRecalledTask(
  scope: string,
  taskId: string,
  recalledAt?: string | null,
  store?: LocalRecallKvStore,
): Promise<ReadonlyMap<string, string>> {
  const cleanId = taskId.trim();
  if (!cleanId) return readLocalRecalledTasksSync(scope);
  const base = new Map(readLocalRecalledTasksSync(scope));
  base.delete(cleanId); // refresh insertion order for LRU trimming
  base.set(cleanId, recalledAt || new Date().toISOString());
  const next = trimRecalledMap(base);
  localRecallMemory.set(scope, next);
  const key = localRecallStorageKey(scope);
  const raw = serializeRecalledMap(next);
  try {
    if (store) {
      await store.setItem(key, raw);
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, raw);
    }
  } catch {
    // best-effort persistence
  }
  return next;
}

/** 仅在服务端明确返回 403 forbidden 或网络硬失败需要回滚时移除本地撤回记录。 */
export async function unrecordLocalRecalledTask(
  scope: string,
  taskId: string,
  store?: LocalRecallKvStore,
): Promise<ReadonlyMap<string, string>> {
  const cleanId = taskId.trim();
  const base = new Map(readLocalRecalledTasksSync(scope));
  if (!cleanId || !base.delete(cleanId)) return base;
  localRecallMemory.set(scope, base);
  const key = localRecallStorageKey(scope);
  const raw = serializeRecalledMap(base);
  try {
    if (store) {
      await store.setItem(key, raw);
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, raw);
    }
  } catch {
    // best-effort persistence
  }
  return base;
}

/** 将本地撤回态叠加到拉取/缓存恢复的消息列表上，确保轮询不会把已撤回消息或其回复复活。 */
export function applyLocalRecalledOverlay<T extends RecallableChatRow>(
  rows: readonly T[],
  recalled: ReadonlyMap<string, string>,
): T[] {
  if (!rows.length || recalled.size === 0) return rows as T[];
  let changed = false;
  const out = rows.map(row => {
    const tid = typeof row.task_id === 'string' ? row.task_id : '';
    if (!tid) return row;
    const at = recalled.get(tid);
    if (!at) return row;
    if (isRecalledTask(row) && !row.result && !row.reply) return row;
    changed = true;
    return markTaskRecalled(row, at);
  });
  return changed ? out : (rows as T[]);
}

export function resetLocalRecalledMemoryForTest(): void {
  localRecallMemory.clear();
}
