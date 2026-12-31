import { parseUsageReport, rankUsage, type UsageHours } from './hub-usage-model';

export function taskNodeUsage(raw: unknown, network: string, hours: UsageHours) {
  const { rows } = rankUsage(parseUsageReport(raw, network, hours));
  return nodeChart(rows.map(row => ({ id: row.id, label: row.alias || row.id, tokens: row.counts!.total })));
}

// The two charts use the same sorted population. Only presentation rounds percentages.
export type NodeVolume = { id: string; label: string; tokens: number };

export function nodeChart(nodes: NodeVolume[]) {
  const total = nodes.reduce((sum, node) => sum + node.tokens, 0);
  if (!Number.isSafeInteger(total)) throw new Error('invalid_usage_total');
  const max = nodes[0]?.tokens || 1;
  let offset = 0;
  const rows = nodes.map(node => {
    const share = total ? node.tokens / total : 0;
    const start = offset;
    offset += node.tokens;
    const pct = share * 100;
    return {
      ...node,
      percent: pct > 0 && pct < 0.1 ? '<0.1%' : pct < 100 && pct > 99.9 ? '>99.9%' : `${+pct.toFixed(1)}%`,
      width: 100 * node.tokens / max,
      // A full circle needs two arcs. Zero-volume nodes still belong in the list.
      path: !node.tokens ? '' : node.tokens === total
        ? 'M50 1 A49 49 0 1 1 50 99 A49 49 0 1 1 50 1 Z'
        : `M50 50 L${point(start / total)} A49 49 0 ${share > 0.5 ? 1 : 0} 1 ${point(offset / total)} Z`,
    };
  });
  return { rows, total };
}

function point(fraction: number) {
  const theta = fraction * Math.PI * 2;
  return `${50 + 49 * Math.sin(theta)} ${50 - 49 * Math.cos(theta)}`;
}
