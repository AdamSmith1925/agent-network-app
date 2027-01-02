import { Pressable, ScrollView, View } from 'react-native';
import { Text } from './ui-text';
import { Ionicons } from './icons';
import { colors, radius, spacing } from './theme';
import { t } from './i18n';
import { taskText } from './i18n-tasks';
import { REQ_COLUMNS, REQ_COLUMN_LABEL, type Requirement } from './requirements-model';
import { a11yState } from './TaskBoardParts';
import { setArchiveView } from './task-board-store';
import { archiveCount, archiveViews, toggleArchiveView, visibleStatusCounts, type TaskListSnapshot, type ArchiveView } from './task-list-archive';

export default function TaskListSummary({ snapshot, view, visible, filters, mobile, capable, retry, searching }: {
  snapshot: TaskListSnapshot; view: ArchiveView; visible: Requirement[]; mobile: boolean; capable: boolean; searching: boolean;
  filters: { label: string; clear: () => void }[]; retry: () => void;
}) {
  const { coverage, counts } = snapshot;
  const distribution = visibleStatusCounts(visible);
  const included = view !== 'active';
  const unreadable = view === 'archived' && (coverage === 'failed' || coverage === 'loading');
  const meta = { fontSize: 12, color: colors.textSecondary };
  return (
    <View testID="task-list-summary" style={{ paddingHorizontal: mobile ? spacing.md : spacing.xl,
      paddingBottom: spacing.sm, borderBottomWidth: 1, borderColor: colors.border }}>
      {mobile && capable ? (
        <View style={{ flexDirection: 'row', gap: 2, padding: 2, backgroundColor: colors.subtleFill, borderRadius: radius.control }}>
          {archiveViews.map(key => (
            <Pressable key={key} testID={'task-archive-' + key} accessibilityRole="tab" {...a11yState({ selected: key === view })}
              onPress={() => setArchiveView(key)} style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center',
                borderRadius: radius.control, backgroundColor: key === view ? colors.rowActive : 'transparent' }}>
              <Text style={{ fontSize: 12, color: key === view ? colors.accent : colors.textSecondary, fontWeight: key === view ? '600' : '400' }}>
                {t('taskList.' + key)} {archiveCount(snapshot, key)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: mobile ? 44 : 32 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ alignItems: 'center', gap: spacing.sm }}>
          {filters.map(({ label, clear }, i) => (
            <Pressable key={i} testID={'task-summary-filter-' + i} accessibilityRole="button" onPress={clear}
              style={{ justifyContent: 'center', minHeight: mobile ? 44 : 30 }}>
              <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center', backgroundColor: colors.rowActive, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill }}>
                <Text style={{ fontSize: 12, color: colors.accent }}>{label}</Text>
                <Ionicons name="close" size={13} color={colors.accent} />
              </View>
            </Pressable>
          ))}
          {!unreadable && !searching ? <Text testID="task-list-total" style={{ ...meta, color: colors.text, fontWeight: '600' }}>{t('taskList.matches', { n: visible.length })}</Text> : null}
          {view === 'active' && coverage === 'ready' && counts.archived > 0 ?
            <Text style={meta}>{t('taskList.hidden', { n: counts.archived })}</Text> : null}
        </ScrollView>
        {capable ? <Pressable testID="task-list-include" accessibilityRole="checkbox" {...a11yState({ checked: included })}
          onPress={() => setArchiveView(toggleArchiveView(view))}
          style={{ minHeight: mobile ? 44 : 30, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Ionicons name={included ? 'checkbox' : 'square-outline'} size={16} color={included ? colors.accent : colors.textMuted} />
          <Text style={meta}>{t(view === 'archived' ? 'taskList.onlyArchived' : 'taskSearch.includeArchived')}</Text>
        </Pressable> : null}
      </View>
      {searching ? null : coverage === 'failed' ? <Pressable testID="task-list-retry" accessibilityRole="button" onPress={retry}
        style={{ minHeight: mobile ? 44 : 30, justifyContent: 'center' }}>
        <Text style={{ ...meta, color: colors.failed }}>{t('taskList.failed')}</Text>
      </Pressable> : coverage !== 'ready' ? <Text style={meta}>{t('taskList.' + coverage)}</Text> : null}
      {visible.length ? <Text testID="task-list-distribution" style={{ ...meta, lineHeight: 18 }}>
        {[...REQ_COLUMNS.filter(key => key !== 'abandoned' || distribution[key]).map(key => taskText(REQ_COLUMN_LABEL[key]) + ' ' + distribution[key]),
          ...(included ? [t('taskList.archived') + ' ' + distribution.archived] : [])].join('   ·   ')}
      </Text> : null}
    </View>
  );
}
