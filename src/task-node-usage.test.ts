import { strict as assert } from 'node:assert';
import { pieLabelInk, taskNodeUsage } from './task-node-usage';

const a = { node_id: 'a', alias: 'Agent', input_tokens: 8, output_tokens: 2, total_tokens: 700 };
const b = { ...a, node_id: 'b', alias: 'Agent', cache_read_tokens: 20 };
const base = { ok: true, network_id: 'net', since_hours: 168, nodes: [a, b] };
const chart = (patch = {}, sources?: Parameters<typeof taskNodeUsage>[3]) => taskNodeUsage({ ...base, ...patch }, 'net', 168, sources);
const { rows, total } = chart();
assert.equal(total, 40);
assert.deepEqual(rows.map(r => [r.id, r.percent]), [['b', '75%'], ['a', '25%']]);
assert.equal(rows[0].width, 100);
assert.equal(rows[1].width, 100 * 10 / 30);
assert.match(rows[0].path, /A49 49 0 1 1/);
assert.equal(rows[0].pieLabel?.placement, 'inside');
assert.equal(rows[0].pieLabel?.text, '75%');
assert.equal(rows[1].pieLabel?.placement, 'inside');
assert.equal(rows[1].pieLabel?.text, '25%');
assert.equal(chart({ nodes: [] }).rows.length, 0);

const zero = { ...a, input_tokens: 0, output_tokens: 0, alias: '' };
assert.equal(chart({ nodes: [zero] }).rows[0].path, '');
assert.equal(chart({ nodes: [zero] }).rows[0].label, 'a');
assert.equal(chart({ nodes: [zero] }).rows[0].pieLabel, null);

// Full 100% single slice places its percentage at the circle center (50, 50)
const single = chart({ nodes: [zero, b] });
assert.equal(single.rows[0].path.match(/A49/g)?.length, 2);
assert.deepEqual(single.rows[0].pieLabel, { placement: 'inside', x: 50, y: 50, anchor: 'middle', text: '100%' });

// Small slices (<8%) get outside callout labels with leader lines and anti-overlap spacing
const tiny = chart({
  nodes: [
    { ...b, node_id: 'big', input_tokens: 800, output_tokens: 0, cache_read_tokens: 0, alias: 'Big' },
    { ...a, node_id: 's1', input_tokens: 50, output_tokens: 0, alias: 'S1' },
    { ...a, node_id: 's2', input_tokens: 40, output_tokens: 0, alias: 'S2' },
    { ...a, node_id: 's3', input_tokens: 30, output_tokens: 0, alias: 'S3' },
    { ...a, node_id: 's4', input_tokens: 20, output_tokens: 0, alias: 'S4' },
    { ...a, node_id: 's5', input_tokens: 10, output_tokens: 0, alias: 'S5' },
  ],
});
assert.equal(tiny.rows[0].pieLabel?.placement, 'inside');
const outside = tiny.rows.slice(1).map(r => r.pieLabel);
assert.ok(outside.every(l => l && l.placement === 'outside' && l.leaderPath.startsWith('M')));
for (const side of ['left', 'right'] as const) {
  const ys = outside.filter(l => l?.placement === 'outside' && l.side === side).map(l => l!.y).sort((x, y) => x - y);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= 11, `outside ${side} labels must not overlap`);
}

assert.equal(chart({ nodes: [a, { ...b, input_tokens: 50000 }] }).rows[1].percent, '<0.1%');

// Node name resolution: blank alias or bare node_id falls back to directory / people display name
const rawCodeNodes = {
  nodes: [
    { node_id: 'node_5796f28791ef44d4', alias: '', input_tokens: 300, output_tokens: 100 },
    { node_id: 'node_bare_id', alias: 'node_bare_id', input_tokens: 200, output_tokens: 50 },
    { node_id: 'node_people_only', alias: '', input_tokens: 100, output_tokens: 20 },
  ],
};
const resolved = chart(rawCodeNodes, {
  directory: [
    { node_id: 'node_5796f28791ef44d4', alias: '客户端鸽', node_name: null, network_id: 'net' },
    { node_id: 'node_bare_id', alias: 'hub_cat', node_name: 'Hub猫', network_id: 'net' },
    { node_id: 'node_5796f28791ef44d4', alias: 'WRONG_NET', network_id: 'other' },
  ],
  people: [
    { kind: 'node', id: 'node_people_only', name: '通信鸽', networkId: 'net' },
    { kind: 'user', id: 'node_people_only', name: 'HumanShouldBeIgnored', networkId: 'net' },
  ],
});
assert.deepEqual(
  resolved.rows.map(r => [r.id, r.label]),
  [
    ['node_5796f28791ef44d4', '客户端鸽'],
    ['node_bare_id', 'Hub猫'],
    ['node_people_only', '通信鸽'],
  ],
);

// Contrast ink helper picks high-contrast ink for both light-theme and dark-theme fills
assert.equal(pieLabelInk('#375ada'), '#ffffff');
assert.equal(pieLabelInk('#15803d'), '#ffffff');
assert.equal(pieLabelInk('#22c55e'), '#0b0b0d');
assert.equal(pieLabelInk('#f59e0b'), '#0b0b0d');
assert.equal(pieLabelInk('#a1a1aa'), '#0b0b0d');

for (const patch of [
  { network_id: 'other' }, { since_hours: 720 }, { node_id: 'a' }, { ok: false },
  { nodes: [a, a] }, { nodes: [{ ...a, network_id: 'other' }] },
  { nodes: [{ ...a, input_tokens: -1 }] }, { nodes: [{ ...a, input_tokens: Number.MAX_SAFE_INTEGER }] },
]) assert.throws(() => chart(patch));

console.log('Agent token charts passed');
