import { latestChatMessage, type ChatLatestItem } from './agent-row-model';
import { latestMessageAtByAgent, type UnreadCountSource } from './agent-unread-counts';
import { replyUnreadByAgent } from './reply-unread';
import { unreadCountForAgentRow } from './unread-badge';

// Use the same near-bottom threshold as the in-chat new-message counter.
// The jump pill only appears after 200px, which would also include older rows.
export const CHAT_LATEST_OFFSET = 40;

export function canReadOnInteraction(
  snap: UnreadCountSource, alias: string, visible: readonly ChatLatestItem[], offset: number,
): boolean {
  const { ledger, serverBody, replyRows, replyUsername, replyWatermarks } = snap;
  if (!alias || ledger.open !== alias || !ledger.foreground || offset >= CHAT_LATEST_OFFSET || !visible.length) return false;
  const replies = replyUnreadByAgent(replyRows, replyUsername, replyWatermarks);
  if (!unreadCountForAgentRow(serverBody, ledger, alias, replies)) return false;

  // The sidebar and chat poll separately. Never acknowledge a message newer
  // than the latest visible server row (including replies to existing tasks).
  const latest = latestChatMessage(visible);
  return !!latest && latest.at >= (latestMessageAtByAgent(snap)[alias] ?? 0);
}
