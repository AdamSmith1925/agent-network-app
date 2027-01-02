import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { HubConfig } from './api';
import { useChatTheme } from './chat-theme';
import { useTranslation } from './i18n-react';
import { Ionicons } from './icons';
import { listChatBoardCards, RequirementsHubError } from './requirements-hub';
import { REQ_COLUMNS } from './requirements-model';
import { shortIdLabel } from './task-short-id';
import { spacing, type as size, weight } from './theme';
import { Text } from './ui-text';
import { usePoll } from './usePoll';
import './i18n-chat-only-me';

type Cards = Awaited<ReturnType<typeof listChatBoardCards>>;
type Props = {
  cfg: HubConfig; nodeId: string; userId: string; recent?: string;
  onOpenTask?: (id: string, network: string | null) => void;
};

// Mounted only while My tasks is expanded. A new reply triggers a fresh read,
// never a write: the same card can span several turns and be reopened later.
export function ChatBoardTasks({ cfg, nodeId, userId, recent, onOpenTask }: Props) {
  const { colors } = useChatTheme();
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(8);
  const [retry, setRetry] = useState(0);
  const [snapshot, setSnapshot] = useState<{ scope: object; data: Cards | 'error' | null }>();
  const request = useRef(0);
  const scope = useMemo(() => ({}), [cfg.serverUrl, cfg.token, cfg.networkId, cfg.profileId, userId, nodeId]);
  const data = snapshot?.scope === scope ? snapshot.data : null;
  useEffect(() => () => { request.current++; }, [scope]);
  usePoll(async () => {
    const id = ++request.current;
    try {
      const result = await listChatBoardCards(cfg, userId, nodeId);
      if (id === request.current) setSnapshot({ scope, data: result });
    } catch (e) {
      const unavailable = e instanceof RequirementsHubError && [401, 403, 404].includes(e.status);
      if (id === request.current) setSnapshot({ scope, data: unavailable ? null : 'error' });
    }
  }, 30_000, [scope, recent, retry]);

  const note = { fontSize: size.small, color: colors.textSecondary };
  if (data === 'error') return (
    <Pressable accessibilityRole="button" onPress={() => setRetry(i => i + 1)}
      style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <Text style={note}>{t('chat.myTasks.boardError')}</Text>
      <Text style={{ ...note, color: colors.accent }}>{t('chat.myTasks.retry')}</Text>
    </Pressable>
  );
  if (!data || (!data.rows.length && !data.truncated)) return null;
  const counts = REQ_COLUMNS.flatMap(column => {
    const n = data.rows.filter(row => row.column === column).length;
    return n ? [t('chat.myTasks.board.' + column) + ' ' + n] : [];
  });
  return (
    <View testID="chat-board">
      <Pressable testID="chat-board-toggle" accessibilityRole="button" accessibilityState={{ expanded }}
        onPress={() => setExpanded(v => !v)}
        style={{ minHeight: 44, flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        <Text style={{ ...note, fontWeight: weight.strong, color: colors.accent }}>{t('chat.myTasks.board')}</Text>
        <Text style={{ ...note, flex: 1 }}>{data.truncated ? t('chat.myTasks.boardPartial') : counts.join(' · ')}</Text>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={15} color={colors.textMuted} />
      </Pressable>
      {expanded && <>
        <Text style={note}>{t('chat.myTasks.boardHint')}</Text>
        {data.rows.slice(0, limit).map(row => (
          <Pressable key={row.id} testID={'chat-board-card-' + row.id} disabled={!onOpenTask}
            accessibilityRole={onOpenTask ? 'button' : undefined} onPress={() => onOpenTask?.(row.id, cfg.networkId ?? null)}
            style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, opacity: pressed ? 0.65 : 1 })}>
            <Text style={{ ...note, maxWidth: '38%', color: row.column === 'doing' ? colors.running : colors.textSecondary }}>
              {t('chat.myTasks.board.' + row.column)}
            </Text>
            <Text numberOfLines={2} style={{ flex: 1, color: colors.text, fontSize: size.body }}>
              {[shortIdLabel(row), row.name].filter(Boolean).join(' ')}
            </Text>
            {onOpenTask && <Ionicons name="chevron-forward" color={colors.textMuted} size={15} />}
          </Pressable>
        ))}
        {limit < data.rows.length && <Pressable accessibilityRole="button" onPress={() => setLimit(n => n + 8)}
          style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ ...note, color: colors.accent }}>{t('chat.myTasks.boardMore')}</Text>
        </Pressable>}
      </>}
    </View>
  );
}
