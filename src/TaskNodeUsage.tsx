import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { G, Path, Text as SvgText } from 'react-native-svg';
import { fetchHubNodes, type HubConfig } from './api';
import { resolveUsageNetwork, readUsage, UsageHttpError } from './hub-usage-api';
import type { UsageDirectory, UsageHours } from './hub-usage-model';
import { useTranslation } from './i18n-react';
import { Ionicons } from './icons';
import { pieLabelInk, taskNodeUsage, type UsagePersonHint } from './task-node-usage';
import { colors, onThemeChange, radius } from './theme';
import { a11yState } from './TaskBoardParts';
import { Text } from './ui-text';

const windows = [24, 168, 720] as const;
const digits = new Intl.NumberFormat('en-US');
type Chart = ReturnType<typeof taskNodeUsage>;
type Result = { cfg: HubConfig; hours: UsageHours; network?: string; raw?: unknown; error?: string };

export default function TaskNodeUsage({
  cfg,
  wide,
  people,
}: {
  cfg: HubConfig;
  wide: boolean;
  people?: readonly UsagePersonHint[];
}) {
  const { t } = useTranslation();
  const [theme, setTheme] = useState(0);
  useEffect(() => onThemeChange(() => setTheme(n => n + 1)), []);
  const s = useMemo(makeStyles, [theme]);
  const [hours, setHours] = useState<UsageHours>(168);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<Result>();
  const [directoryState, setDirectoryState] = useState<{ scope: string; nodes: UsageDirectory }>();
  const current = result?.cfg === cfg && result.hours === hours ? result : undefined;
  const activeNetwork = current?.network ?? '';
  const dirScope = activeNetwork ? `${cfg.serverUrl}|${cfg.token}|${activeNetwork}` : '';
  const directory = dirScope && directoryState?.scope === dirScope ? directoryState.nodes : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    let active = true;
    async function load(): Promise<Result> {
      const network = await resolveUsageNetwork(cfg);
      if (!network || network === 'all') return { cfg, hours, error: 'hubUsage.choose' };
      const raw = await readUsage(cfg, network, hours, controller.signal);
      // Validate payload immediately so malformed responses surface error state here.
      taskNodeUsage(raw, network, hours);
      return { cfg, hours, network, raw };
    }
    load().then(value => { if (active) setResult(value); }).catch(err => {
      if (!active) return;
      const status = err instanceof UsageHttpError ? err.status : 0;
      const error = status === 401 || status === 403 ? 'hubUsage.denied'
        : status === 404 || status === 501 ? 'hubUsage.unsupported' : 'hubUsage.failed';
      setResult({ cfg, hours, error });
    }).finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [cfg, hours, refresh]);

  // Directory metadata resolves node_id -> alias/node_name without blocking initial chart totals.
  useEffect(() => {
    if (!activeNetwork || !dirScope) return;
    let active = true;
    void fetchHubNodes({ ...cfg, networkId: activeNetwork }, { light: true }).then(res => {
      if (active && Array.isArray(res.nodes)) {
        setDirectoryState({ scope: dirScope, nodes: res.nodes });
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [cfg, activeNetwork, dirScope, refresh]);

  const chart = useMemo<Chart | undefined>(() => {
    if (!current?.raw || !current.network) return undefined;
    try {
      return taskNodeUsage(current.raw, current.network, hours, { directory, people });
    } catch {
      return undefined;
    }
  }, [current, hours, directory, people]);

  return (
    <View style={s.panel} testID="task-token-chart">
      <View style={[s.header, wide && s.inline]}>
        <View style={s.title}>
          <Text style={s.heading}>{t('dash.tokens')}</Text>
          <Text style={s.small}>{t('dash.tokensScope')}</Text>
        </View>
        <View style={s.controls}>
          {windows.map(h => (
            <Pressable key={h} testID={`task-token-${h}`} accessibilityRole="button"
              {...a11yState({ selected: h === hours })} onPress={() => {
                if (h !== hours) { setResult(undefined); setHours(h); }
              }} style={[s.control, h === hours && { backgroundColor: colors.tonalBg }]}>
              <Text style={[s.small, { color: h === hours ? colors.accent : colors.textSecondary }]}>{t(`hubUsage.window${h}`)}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" accessibilityLabel={t('hubUsage.refresh')} testID="task-token-refresh"
            onPress={() => { setResult(undefined); setRefresh(n => n + 1); }} style={s.control}>
            <Ionicons name="refresh-outline" size={17} color={colors.textSecondary} />
          </Pressable>
        </View>
      </View>
      {chart?.rows.length ? <Charts chart={chart} wide={wide} s={s} /> :
        <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary }}>
          {t(current?.error || (current ? 'hubUsage.none' : 'hubUsage.loading'))}
        </Text>}
    </View>
  );
}

function Charts({ chart, wide, s }: { chart: Chart; wide: boolean; s: ReturnType<typeof makeStyles> }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const [focus, setFocus] = useState('');
  const { rows, total } = chart;
  const palette = [colors.accent, colors.running, colors.blocked, colors.broadcast, colors.failed, colors.textSecondary];
  const tint = (index: number) => palette[index % palette.length];
  const hasOutsideLabels = rows.some(row => row.pieLabel?.placement === 'outside');
  return (
    <View style={[s.charts, wide && s.inline]}>
      <View style={s.pie}>
        <Text style={s.small}>{t('dash.tokensShare')}</Text>
        {total > 0 ? (
          <Svg
            width={hasOutsideLabels ? (wide ? 250 : 218) : (wide ? 174 : 148)}
            height={hasOutsideLabels ? (wide ? 176 : 154) : (wide ? 174 : 148)}
            viewBox={hasOutsideLabels ? '-38 -12 176 124' : '0 0 100 100'}
            accessible={false}
          >
            {rows.map((row, i) => row.path ? (
              <Path key={row.id} d={row.path} fill={tint(i)} opacity={focus && focus !== row.id ? 0.24 : 1}
                stroke={colors.card} strokeWidth={0.65} />
            ) : null)}
            {rows.map((row, i) => {
              const lbl = row.pieLabel;
              if (!lbl) return null;
              const dimmed = focus && focus !== row.id;
              if (lbl.placement === 'inside') {
                return (
                  <SvgText
                    key={`pct-${row.id}`}
                    x={lbl.x}
                    y={lbl.y + 2.6}
                    textAnchor="middle"
                    fontSize={7.8}
                    fontWeight="700"
                    fill={pieLabelInk(tint(i))}
                    opacity={dimmed ? 0.28 : 1}
                  >
                    {lbl.text}
                  </SvgText>
                );
              }
              return (
                <G key={`pct-${row.id}`} opacity={dimmed ? 0.24 : 1}>
                  <Path d={lbl.leaderPath} fill="none" stroke={tint(i)} strokeWidth={0.85} />
                  <SvgText
                    x={lbl.x}
                    y={lbl.y + 2.4}
                    textAnchor={lbl.anchor}
                    fontSize={7.2}
                    fontWeight="600"
                    fill={colors.text}
                  >
                    {lbl.text}
                  </SvgText>
                </G>
              );
            })}
          </Svg>
        ) : null}
        <Text testID="task-token-total" style={{ color: colors.text, fontWeight: '600', fontSize: 16 }}>
          {total ? `${digits.format(total)} Tokens` : t('dash.tokensZero')}
        </Text>
      </View>
      <View style={[s.bars, wide && { flex: 1 }]}>
        {(all ? rows : rows.slice(0, 5)).map((row, i) => (
          <Pressable key={row.id} accessibilityRole="button" {...a11yState({ selected: focus === row.id, disabled: !row.tokens })}
            disabled={!row.tokens} onPress={() => setFocus(focus === row.id ? '' : row.id)}
            style={[s.row, focus === row.id && { backgroundColor: colors.tonalBg }]}>
            <View style={s.meta}>
              <View style={[s.dot, { backgroundColor: tint(i) }]} />
              <Text style={{ flex: 1, color: colors.text, fontSize: 13 }} numberOfLines={1}>{row.label}</Text>
              <Text style={s.amount}>{digits.format(row.tokens)}</Text>
              <Text style={[s.amount, s.percent]}>{row.percent}</Text>
            </View>
            <View style={[s.track, { backgroundColor: colors.subtleFill }]}>
              <View style={[s.track, { width: `${row.width}%`, backgroundColor: tint(i) }]} />
            </View>
          </Pressable>
        ))}
        {rows.length > 5 && <Pressable accessibilityRole="button" {...a11yState({ expanded: all })}
          onPress={() => { setAll(!all); setFocus(''); }} style={s.control} testID="task-token-expand">
          <Text style={{ color: colors.accent }}>{all ? t('dash.collapse') : t('dash.tokensAll', { n: rows.length })}</Text>
        </Pressable>}
      </View>
    </View>
  );
}

const makeStyles = () => StyleSheet.create({
  panel: { gap: 16 },
  header: { gap: 8, justifyContent: 'space-between' },
  inline: { flexDirection: 'row', alignItems: 'center' },
  title: { flexShrink: 1, gap: 5 },
  controls: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  control: { minHeight: 40, minWidth: 40, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', borderRadius: radius.item },
  heading: { color: colors.text, fontSize: 16, fontWeight: '600' },
  small: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  charts: { gap: 18 },
  pie: { alignItems: 'center', gap: 8, paddingHorizontal: 8 },
  bars: { minWidth: 0 },
  row: { minHeight: 46, gap: 7, paddingVertical: 8, paddingHorizontal: 5, borderRadius: radius.item },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  amount: { color: colors.text, fontSize: 12, fontVariant: ['tabular-nums'], textAlign: 'right' },
  percent: { color: colors.textSecondary, minWidth: 44 },
  dot: { height: 8, width: 8, borderRadius: radius.mark },
  track: { height: 6, borderRadius: radius.pill },
});
