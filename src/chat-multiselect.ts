// Pure multi-select model for ChatScreen (no React Native dependencies).
//
// Each HubTask row in ChatScreen can render up to two distinct visual messages:
//   - `sent`  : the user's outgoing message (or a peer's request to this agent)
//   - `reply` : the agent's reply (or a proactive agent message)
//
// Multi-select addresses each visible message independently via `${msgKey}:${part}` so
// users can select/deselect their own messages, agent replies, or any combination across
// multiple turns, forward them in exact chronological order with accurate author/text/kind,
// delete only the chosen half (or whole row), and exit cleanly with Escape.

import { msgKey } from './chat-actions';

export type MessageSelectionPart = 'sent' | 'reply';

export interface MultiselectRowLike {
  _localId?: string;
  task_id?: string;
  _proactive?: boolean;
  _hideSent?: boolean;
  content?: string;
  result?: string;
  reply?: string;
}

export interface MultiselectPickedMessage<T extends MultiselectRowLike = MultiselectRowLike> {
  item: T;
  author: string;
  text: string;
  kind: MessageSelectionPart;
}

export function selectionKey(messageKey: string, part: MessageSelectionPart): string {
  const clean = (messageKey || '').trim();
  return clean ? `${clean}:${part}` : '';
}

export function parseSelectionKey(raw: string): { messageKey: string; part: MessageSelectionPart } | null {
  const clean = (raw || '').trim();
  const sep = clean.lastIndexOf(':');
  if (sep <= 0) return null;
  const messageKey = clean.slice(0, sep);
  const part = clean.slice(sep + 1);
  if (part !== 'sent' && part !== 'reply') return null;
  return { messageKey, part };
}

/** Resolve the initial per-message selection key when entering multi-select from a context/long-press menu. */
export function initialSelectionKey(
  item: MultiselectRowLike,
  kind?: MessageSelectionPart | null,
): string {
  const base = msgKey(item);
  if (!base) return '';
  if (kind === 'sent' || kind === 'reply') {
    if (kind === 'sent' && (item._proactive || item._hideSent)) return selectionKey(base, 'reply');
    return selectionKey(base, kind);
  }
  const part: MessageSelectionPart = item._proactive || item._hideSent ? 'reply' : 'sent';
  return selectionKey(base, part);
}

/** Pure single-click toggle for a message's selection circle or row. */
export function toggleSelectionKey(selectedKeys: readonly string[], key: string): string[] {
  const clean = (key || '').trim();
  if (!clean) return [...selectedKeys];
  return selectedKeys.includes(clean)
    ? selectedKeys.filter(k => k !== clean)
    : [...selectedKeys, clean];
}

export function hasSelectedSent<T extends MultiselectRowLike>(
  item: T,
  isRecalled: (row: T) => boolean,
): boolean {
  return !isRecalled(item) && !item._proactive && !item._hideSent;
}

export function hasSelectedReply<T extends MultiselectRowLike>(
  item: T,
  isRecalled: (row: T) => boolean,
): boolean {
  return !isRecalled(item) && Boolean(item.result || item.reply);
}

/**
 * Collect selected messages in chronological order (oldest -> newest; `messages` is newest-first).
 * Within a single task pair, `sent` always precedes `reply`.
 */
export function collectSelectedMessages<T extends MultiselectRowLike>(
  messages: readonly T[],
  selectedKeys: readonly string[],
  resolvers: {
    isRecalled: (row: T) => boolean;
    sentMeta: (row: T) => { author: string; text: string };
    replyMeta: (row: T) => { author: string; text: string };
  },
): MultiselectPickedMessage<T>[] {
  const chosen = new Set(selectedKeys);
  if (chosen.size === 0) return [];
  const ordered = messages.slice().reverse();
  const out: MultiselectPickedMessage<T>[] = [];
  for (const item of ordered) {
    const base = msgKey(item);
    if (!base) continue;
    if (hasSelectedSent(item, resolvers.isRecalled) && chosen.has(selectionKey(base, 'sent'))) {
      const { author, text } = resolvers.sentMeta(item);
      if (text) out.push({ item, author, text, kind: 'sent' });
    }
    if (hasSelectedReply(item, resolvers.isRecalled) && chosen.has(selectionKey(base, 'reply'))) {
      const { author, text } = resolvers.replyMeta(item);
      if (text) out.push({ item, author, text, kind: 'reply' });
    }
  }
  return out;
}

/**
 * Remove only the selected message part(s) from the local message list.
 * - If all visible parts of a task row are selected -> drop the row.
 * - If only `reply` is selected on a pair -> clear `result`/`reply` and keep the `sent` bubble.
 * - If only `sent` is selected on a pair -> mark `_hideSent: true` and keep the `reply` bubble intact.
 */
export function deleteSelectedMessageParts<T extends MultiselectRowLike>(
  messages: readonly T[],
  selectedKeys: readonly string[],
  isRecalled: (row: T) => boolean,
): T[] {
  const chosen = new Set(selectedKeys);
  if (chosen.size === 0) return [...messages];
  const next: T[] = [];
  for (const item of messages) {
    const base = msgKey(item);
    if (!base) {
      next.push(item);
      continue;
    }
    const sentVisible = hasSelectedSent(item, isRecalled);
    const replyVisible = hasSelectedReply(item, isRecalled);
    const dropSent = sentVisible && chosen.has(selectionKey(base, 'sent'));
    const dropReply = replyVisible && chosen.has(selectionKey(base, 'reply'));
    if (!dropSent && !dropReply) {
      next.push(item);
      continue;
    }
    const keepSent = sentVisible && !dropSent;
    const keepReply = replyVisible && !dropReply;
    if (!keepSent && !keepReply) {
      continue;
    }
    if (dropReply) {
      next.push({ ...item, result: undefined, reply: undefined });
    } else {
      next.push({ ...item, _hideSent: true });
    }
  }
  return next;
}

/**
 * Escape key handler decision for exiting multi-select mode.
 * Respects higher-priority overlays (menus, forward picker, viewer, search, info panel, IME composition).
 */
export function shouldExitSelectionOnEscape(ctx: {
  selectionMode: boolean;
  key?: string | null;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  hasBlockingOverlay: boolean;
}): boolean {
  if (!ctx.selectionMode) return false;
  if (ctx.defaultPrevented || ctx.isComposing) return false;
  if (ctx.hasBlockingOverlay) return false;
  return ctx.key === 'Escape' || ctx.key === 'Esc';
}
