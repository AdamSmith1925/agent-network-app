import { parseUsageReport, rankUsage, type UsageDirectory, type UsageHours, type UsageRow } from './hub-usage-model';

export type UsagePersonHint = {
  kind?: string;
  id: string;
  name?: string | null;
  displayName?: string | null;
  networkId?: string | null;
};

export type UsageLabelSources = {
  directory?: UsageDirectory | null;
  people?: readonly UsagePersonHint[] | null;
};

const clean = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const realName = (candidate: string, id: string) => (candidate && candidate !== id ? candidate : '');

function enrichUsageLabels(rows: readonly UsageRow[], network: string, sources?: UsageLabelSources): UsageRow[] {
  const dirById = new Map<string, { name: string; alias: string }>();
  for (const node of sources?.directory ?? []) {
    const id = clean(node?.node_id);
    if (!id || (node.network_id != null && clean(node.network_id) !== network)) continue;
    dirById.set(id, { name: clean(node.node_name), alias: clean(node.alias) });
  }
  const personById = new Map<string, { name: string; displayName: string }>();
  for (const person of sources?.people ?? []) {
    const id = clean(person?.id);
    if (!id) continue;
    if (person.kind && person.kind !== 'node') continue;
    if (person.networkId != null && clean(person.networkId) !== network) continue;
    personById.set(id, { name: clean(person.name), displayName: clean(person.displayName) });
  }
  return rows.map(row => {
    const dir = dirById.get(row.id);
    const person = personById.get(row.id);
    const name = realName(dir?.name ?? '', row.id)
      || realName(person?.displayName ?? '', row.id)
      || realName(row.name, row.id);
    const alias = realName(dir?.alias ?? '', row.id)
      || realName(person?.name ?? '', row.id)
      || realName(row.alias, row.id);
    return { ...row, name, alias: alias || row.alias };
  });
}

export function taskNodeUsage(raw: unknown, network: string, hours: UsageHours, sources?: UsageLabelSources) {
  const enriched = enrichUsageLabels(parseUsageReport(raw, network, hours), network, sources);
  const { rows } = rankUsage(enriched);
  return nodeChart(rows.map(row => ({
    id: row.id,
    label: row.name || row.alias || row.id,
    tokens: row.counts!.total,
  })));
}

// The two charts use the same sorted population. Only presentation rounds percentages.
export type NodeVolume = { id: string; label: string; tokens: number };

export type PieSliceLabel =
  | {
      placement: 'inside';
      x: number;
      y: number;
      anchor: 'middle';
      text: string;
    }
  | {
      placement: 'outside';
      side: 'left' | 'right';
      x: number;
      y: number;
      anchor: 'start' | 'end';
      leaderPath: string;
      text: string;
    };

export type NodeChartRow = NodeVolume & {
  share: number;
  percent: string;
  width: number;
  path: string;
  pieLabel: PieSliceLabel | null;
};

const INSIDE_MIN_SHARE = 0.08;
const MAX_OUTSIDE_PER_SIDE = 6;
const OUTSIDE_MIN_GAP = 11.5;
const OUTSIDE_MIN_Y = -4;
const OUTSIDE_MAX_Y = 104;

export function nodeChart(nodes: NodeVolume[]): { rows: NodeChartRow[]; total: number } {
  const total = nodes.reduce((sum, node) => sum + node.tokens, 0);
  if (!Number.isSafeInteger(total)) throw new Error('invalid_usage_total');
  const max = nodes[0]?.tokens || 1;
  let offset = 0;

  type OutsideCandidate = {
    index: number;
    tokens: number;
    side: 'left' | 'right';
    rimX: number;
    rimY: number;
    elbowX: number;
    desiredY: number;
    text: string;
  };
  const outsideCandidates: OutsideCandidate[] = [];

  const rows: NodeChartRow[] = nodes.map((node, index) => {
    const share = total ? node.tokens / total : 0;
    const start = offset;
    offset += node.tokens;
    const pct = share * 100;
    const percent = pct > 0 && pct < 0.1 ? '<0.1%' : pct < 100 && pct > 99.9 ? '>99.9%' : `${+pct.toFixed(1)}%`;

    let pieLabel: PieSliceLabel | null = null;
    if (node.tokens > 0 && total > 0) {
      if (node.tokens === total) {
        pieLabel = { placement: 'inside', x: 50, y: 50, anchor: 'middle', text: percent };
      } else {
        const midFraction = (start + node.tokens / 2) / total;
        const theta = midFraction * Math.PI * 2;
        const sin = Math.sin(theta);
        const cos = Math.cos(theta);
        if (share >= INSIDE_MIN_SHARE) {
          const r = share >= 0.25 ? 29 : 33;
          pieLabel = {
            placement: 'inside',
            x: round2(50 + r * sin),
            y: round2(50 - r * cos),
            anchor: 'middle',
            text: percent,
          };
        } else {
          const side: 'left' | 'right' = sin >= 0 ? 'right' : 'left';
          const rimX = round2(50 + 49 * sin);
          const rimY = round2(50 - 49 * cos);
          const elbowX = round2(50 + 55 * sin);
          const desiredY = clamp(round2(50 - 55 * cos), OUTSIDE_MIN_Y, OUTSIDE_MAX_Y);
          outsideCandidates.push({ index, tokens: node.tokens, side, rimX, rimY, elbowX, desiredY, text: percent });
        }
      }
    }

    return {
      ...node,
      share,
      percent,
      width: 100 * node.tokens / max,
      // A full circle needs two arcs. Zero-volume nodes still belong in the list.
      path: !node.tokens ? '' : node.tokens === total
        ? 'M50 1 A49 49 0 1 1 50 99 A49 49 0 1 1 50 1 Z'
        : `M50 50 L${point(start / total)} A49 49 0 ${share > 0.5 ? 1 : 0} 1 ${point(offset / total)} Z`,
      pieLabel,
    };
  });

  // Distribute outside callout labels on left & right sides without overlap.
  for (const side of ['right', 'left'] as const) {
    const picked = outsideCandidates
      .filter(c => c.side === side)
      .sort((a, b) => b.tokens - a.tokens || a.index - b.index)
      .slice(0, MAX_OUTSIDE_PER_SIDE)
      .sort((a, b) => a.desiredY - b.desiredY || a.index - b.index);
    if (!picked.length) continue;

    const ys = picked.map(c => c.desiredY);
    // Forward pass: enforce minimum spacing downwards
    for (let i = 1; i < ys.length; i++) {
      if (ys[i] < ys[i - 1] + OUTSIDE_MIN_GAP) ys[i] = ys[i - 1] + OUTSIDE_MIN_GAP;
    }
    // Clamp overflow at bottom and push upwards if needed
    const last = ys.length - 1;
    if (ys[last] > OUTSIDE_MAX_Y) {
      ys[last] = OUTSIDE_MAX_Y;
      for (let i = last - 1; i >= 0; i--) {
        if (ys[i] > ys[i + 1] - OUTSIDE_MIN_GAP) ys[i] = ys[i + 1] - OUTSIDE_MIN_GAP;
      }
      if (ys[0] < OUTSIDE_MIN_Y) {
        const shift = OUTSIDE_MIN_Y - ys[0];
        for (let i = 0; i < ys.length; i++) ys[i] = Math.min(OUTSIDE_MAX_Y, ys[i] + shift);
      }
    }

    const tickX = side === 'right' ? 105 : -5;
    const textX = side === 'right' ? 107 : -7;
    const anchor = side === 'right' ? 'start' : 'end';
    picked.forEach((c, i) => {
      const y = round2(ys[i]);
      const dy = y - 50;
      const circleClearance = Math.abs(dy) < 51 ? Math.sqrt(Math.max(0, 51 * 51 - dy * dy)) : 0;
      const elbowX = side === 'right'
        ? Math.min(tickX, Math.max(c.elbowX, round2(50 + circleClearance + 3)))
        : Math.max(tickX, Math.min(c.elbowX, round2(50 - circleClearance - 3)));
      rows[c.index] = {
        ...rows[c.index],
        pieLabel: {
          placement: 'outside',
          side,
          x: textX,
          y,
          anchor,
          leaderPath: `M${c.rimX} ${c.rimY} L${elbowX} ${y} L${tickX} ${y}`,
          text: c.text,
        },
      };
    });
  }

  return { rows, total };
}

/** Pick dark or white text on a hex slice fill for WCAG AA readability in both light and dark themes. */
export function pieLabelInk(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const whiteContrast = 1.05 / (lum + 0.05);
  const darkContrast = (lum + 0.05) / 0.05;
  return whiteContrast >= darkContrast ? '#ffffff' : '#0b0b0d';
}

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

function round2(v: number) {
  return Math.round(v * 100) / 100;
}

function point(fraction: number) {
  const theta = fraction * Math.PI * 2;
  return `${50 + 49 * Math.sin(theta)} ${50 - 49 * Math.cos(theta)}`;
}
