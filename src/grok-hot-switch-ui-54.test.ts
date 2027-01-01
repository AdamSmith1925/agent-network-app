// #54 (Grok P1-9) — Unit tests for Grok hot-switch confirmation & unsupported state UI.
import { readFileSync } from 'node:fs';
import { setLanguagePreference, t } from './i18n';
import './i18n-chat';
import { mergeLightHubNode, sanitizeGrokSwitchReceipt, type HubNode, type NodeConfigRead } from './api';
import {
  evaluateGrokConfigReadback,
  grokConfigScopeKey,
  mergeGrokConfigReadback,
  resolveGrokSwitchAxes,
  type GrokPendingConfigWrite,
} from './grok-model-palette';

let pass = 0;
let total = 0;
const ck = (name: string, ok: boolean) => {
  total++;
  if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}`);
};

const baseCfg = (over: Partial<NodeConfigRead> = {}): NodeConfigRead => ({
  node_id: 'node_a',
  config_revision: 5,
  runtime: 'grok-build-acp',
  model: 'grok-4',
  model_effective: 'grok-4',
  flags: { modelReasoningEffort: 'high' },
  ...over,
});

const baseNode = (over: Partial<HubNode> = {}): HubNode => ({
  node_id: 'node_a',
  alias: 'grok-a',
  runtime: 'grok-build-acp',
  ...over,
});

// 1. Sanitizer + explicit false vs undefined in light/full merge
ck('sanitizeGrokSwitchReceipt accepts all 5 valid states and rejects inconsistent/invalid receipts',
  sanitizeGrokSwitchReceipt({ desired: 'grok-4', status: 'desired', accepted: false })?.status === 'desired'
  && sanitizeGrokSwitchReceipt({ desired: 'grok-4', status: 'accepted', accepted: true })?.status === 'accepted'
  && sanitizeGrokSwitchReceipt({ desired: 'grok-4', status: 'confirmed', accepted: true })?.status === 'confirmed'
  && sanitizeGrokSwitchReceipt({ desired: 'grok-4', status: 'unconfirmed', accepted: false, rpc_code: -32000 })?.rpc_code === -32000
  && sanitizeGrokSwitchReceipt({ desired: 'grok-4', status: 'unconfirmed', accepted: true })?.accepted === true
  && sanitizeGrokSwitchReceipt({ desired: 'high', status: 'unsupported', accepted: false, rpc_code: -32601 })?.status === 'unsupported'
  && sanitizeGrokSwitchReceipt({ desired: 'grok-4', status: 'confirmed', accepted: false }) === undefined
  && sanitizeGrokSwitchReceipt({ desired: 'grok-4', status: 'unsupported', accepted: true }) === undefined
  && sanitizeGrokSwitchReceipt({ desired: 'bad\nmodel', status: 'desired', accepted: false }) === undefined
  && sanitizeGrokSwitchReceipt({ desired: 'grok-4', status: 'unknown', accepted: false }) === undefined);

{
  const fullPrev = baseNode({
    grok_hot_model_capable: false,
    grok_hot_config_capable: true,
    grok_model_switch: { desired: 'grok-4', status: 'unsupported', accepted: false, rpc_code: -32601 },
    grok_reasoning_effort_switch: { desired: 'high', status: 'confirmed', accepted: true },
  });
  const lightIncoming = baseNode({}); // light=1 omits receipts & capabilities
  const mergedLight = mergeLightHubNode(fullPrev, lightIncoming, true);
  ck('mergeLightHubNode preserves explicit false and switch receipts when light=1 omits them',
    mergedLight.grok_hot_model_capable === false
    && mergedLight.grok_hot_config_capable === true
    && mergedLight.grok_model_switch?.status === 'unsupported'
    && mergedLight.grok_reasoning_effort_switch?.status === 'confirmed');

  const fullIncoming = baseNode({ grok_hot_config_capable: false });
  const mergedFull = mergeLightHubNode(fullPrev, fullIncoming, false);
  ck('mergeLightHubNode lets full payload explicit false overwrite previous true',
    mergedFull.grok_hot_config_capable === false);
}

// 2. Scenario A: 仅改模型（model axis updates without mutating effort axis）
{
  const axes = resolveGrokSwitchAxes({
    config: baseCfg({
      grok_hot_model_capable: true,
      grok_hot_config_capable: true,
      grok_model_switch: { desired: 'grok-4.6', status: 'accepted', accepted: true },
      grok_reasoning_effort_switch: { desired: 'high', status: 'confirmed', accepted: true },
    }),
    node: baseNode(),
    activeModel: 'grok-4.6',
    activeEffort: 'high',
    allowedEfforts: ['xhigh', 'high', 'medium', 'low'],
  });
  ck('only-model change: model shows accepted while effort stays confirmed independently',
    axes.model?.state === 'accepted'
    && axes.model.desired === 'grok-4.6'
    && axes.effort?.state === 'confirmed'
    && axes.effort.desired === 'high');
}

// 3. Scenario B: 仅改思考档位（effort unsupported vs unconfirmed clearly distinguished）
{
  const unsupAxes = resolveGrokSwitchAxes({
    config: baseCfg({
      grok_hot_model_capable: true,
      grok_hot_config_capable: false,
      grok_model_switch: { desired: 'grok-4', status: 'confirmed', accepted: true },
      grok_reasoning_effort_switch: { desired: 'xhigh', status: 'unsupported', accepted: false, rpc_code: -32601 },
    }),
    node: baseNode(),
    activeModel: 'grok-4',
    activeEffort: 'high',
    allowedEfforts: ['xhigh', 'high', 'medium', 'low'],
  });
  const unconfAxes = resolveGrokSwitchAxes({
    config: baseCfg({
      grok_hot_model_capable: true,
      grok_hot_config_capable: true,
      grok_model_switch: { desired: 'grok-4', status: 'confirmed', accepted: true },
      grok_reasoning_effort_switch: { desired: 'xhigh', status: 'unconfirmed', accepted: false, rpc_code: -32000 },
    }),
    node: baseNode(),
    activeModel: 'grok-4',
    activeEffort: 'high',
    allowedEfforts: ['xhigh', 'high', 'medium', 'low'],
  });
  ck('only-effort change: strictly distinguishes unsupported (-32601) from unconfirmed (-32000)',
    unsupAxes.model?.state === 'confirmed'
    && unsupAxes.effort?.state === 'unsupported'
    && unsupAxes.effort.rpcCode === -32601
    && unsupAxes.effort.capabilityUnsupported === true
    && unconfAxes.effort?.state === 'unconfirmed'
    && unconfAxes.effort.rpcCode === -32000
    && unconfAxes.effort.capabilityUnsupported === false);

  const evalUnsup = evaluateGrokConfigReadback({
    expectedEffort: 'xhigh',
    targetModel: 'grok-4',
    baseRevision: 4,
    updateId: 'u_1',
    after: baseCfg({
      config_revision: 5,
      grok_reasoning_effort_switch: { desired: 'xhigh', status: 'unsupported', accepted: false, rpc_code: -32601 },
    }),
  });
  ck('evaluateGrokConfigReadback returns kind=unsupported (not unconfirmed/rejected) for unsupported receipt',
    evalUnsup.kind === 'unsupported' && evalUnsup.rpcCode === -32601);
}

// 4. Scenario C: 跨模型切换导致档位不兼容
{
  const axesIncompat = resolveGrokSwitchAxes({
    config: baseCfg({
      model: 'grok-mini',
      model_effective: 'grok-mini',
      grok_hot_model_capable: true,
      grok_hot_config_capable: true,
      grok_model_switch: { desired: 'grok-mini', status: 'confirmed', accepted: true },
      grok_reasoning_effort_switch: { desired: 'xhigh', status: 'confirmed', accepted: true },
    }),
    node: baseNode(),
    activeModel: 'grok-mini',
    activeEffort: null,
    allowedEfforts: ['high', 'medium', 'low'], // xhigh is NOT valid for grok-mini
  });
  const axesNoEfforts = resolveGrokSwitchAxes({
    config: baseCfg({
      grok_hot_config_capable: false,
      grok_reasoning_effort_switch: { desired: 'high', status: 'unsupported', accepted: false },
    }),
    node: baseNode(),
    activeModel: 'grok-fast',
    activeEffort: null,
    allowedEfforts: [], // model supports no reasoning efforts
  });
  ck('cross-model switch drops incompatible effort receipt and hides effort axis when model has 0 efforts',
    axesIncompat.model?.state === 'confirmed'
    && axesIncompat.effort === null
    && axesNoEfforts.effort === null);
}

// 5. Scenario D: 旧 Hub 省略新字段平滑降级 vs 显式 false
{
  const legacyAxes = resolveGrokSwitchAxes({
    config: baseCfg({
      grok_hot_model_capable: undefined,
      grok_hot_config_capable: undefined,
      grok_model_switch: undefined,
      grok_reasoning_effort_switch: undefined,
    }),
    node: baseNode(),
    activeModel: 'grok-4',
    activeEffort: 'high',
    allowedEfforts: ['high', 'medium', 'low'],
  });
  const explicitFalseAxes = resolveGrokSwitchAxes({
    config: baseCfg({
      grok_hot_model_capable: false,
      grok_hot_config_capable: false,
    }),
    node: baseNode(),
    activeModel: 'grok-4',
    activeEffort: 'high',
    allowedEfforts: ['high', 'medium', 'low'],
  });
  ck('legacy Hub omitting new fields degrades to null (no false unsupported), while explicit false shows unsupported',
    legacyAxes.hotModelCapable === null
    && legacyAxes.hotConfigCapable === null
    && legacyAxes.model === null
    && legacyAxes.effort === null
    && explicitFalseAxes.hotModelCapable === false
    && explicitFalseAxes.hotConfigCapable === false
    && explicitFalseAxes.model?.state === 'unsupported'
    && explicitFalseAxes.effort?.state === 'unsupported');
}

// 6. Scenario E: 乱序回读不倒退
{
  const newer = baseCfg({
    config_revision: 6,
    grok_hot_model_capable: true,
    grok_model_switch: { desired: 'grok-4.6', status: 'confirmed', accepted: true },
  });
  const olderRev = baseCfg({
    config_revision: 5,
    grok_model_switch: { desired: 'grok-4.6', status: 'desired', accepted: false },
  });
  const sameRevStale = baseCfg({
    config_revision: 6,
    grok_model_switch: { desired: 'grok-4.6', status: 'accepted', accepted: true },
  });
  const afterOlderRev = mergeGrokConfigReadback(newer, olderRev);
  const afterSameRevStale = mergeGrokConfigReadback(newer, sameRevStale);
  ck('out-of-order readback does not regress older revision or confirmed -> accepted on same revision',
    afterOlderRev?.config_revision === 6
    && afterOlderRev.grok_model_switch?.status === 'confirmed'
    && afterSameRevStale?.grok_model_switch?.status === 'confirmed');
}

// 7. Scenario F: 切换不同节点不串状态
{
  const scopeA = grokConfigScopeKey({ serverUrl: 'https://hub.test', networkId: 'net_1' }, 'node_a');
  const scopeB = grokConfigScopeKey({ serverUrl: 'https://hub.test', networkId: 'net_1' }, 'node_b');
  const pendingA: GrokPendingConfigWrite = {
    writeGen: 1,
    scopeKey: scopeA,
    nodeId: 'node_a',
    expectedModel: 'grok-4.6',
    baseRevision: 5,
    baseUpdateId: null,
    updateId: 'u_a',
    label: 'grok-4.6',
    hot: true,
    submittedAtMs: 1000,
  };
  const nodeBAxes = resolveGrokSwitchAxes({
    config: baseCfg({ node_id: 'node_a', grok_hot_model_capable: false }), // stale config from node_a!
    node: baseNode({ node_id: 'node_b', alias: 'grok-b', grok_hot_model_capable: true }),
    activeModel: 'grok-4',
    activeEffort: null,
    allowedEfforts: ['high', 'low'],
    pendingWrite: pendingA,
    activeScopeKey: scopeB,
  });
  const crossNodeMerge = mergeGrokConfigReadback(
    baseCfg({ node_id: 'node_a', config_revision: 99, grok_hot_model_capable: false }),
    baseCfg({ node_id: 'node_b', config_revision: 2, grok_hot_model_capable: true }),
  );
  ck('switching nodes isolates stale config, pending write, and revision history',
    nodeBAxes.hotModelCapable === true
    && nodeBAxes.model === null
    && crossNodeMerge?.node_id === 'node_b'
    && crossNodeMerge.config_revision === 2
    && crossNodeMerge.grok_hot_model_capable === true);
}

// 8. Bilingual copy & source wiring guards
setLanguagePreference('zh');
const zhUnsup = t('chat.modelPicker.grokStatus.unsupported');
const zhUnconf = t('chat.modelPicker.grokStatus.unconfirmed');
setLanguagePreference('en');
const enUnsup = t('chat.modelPicker.grokStatus.unsupported');
const enUnconf = t('chat.modelPicker.grokStatus.unconfirmed');
setLanguagePreference('zh');
ck('i18n clearly separates unsupported vs unconfirmed copy in zh and en',
  zhUnsup !== zhUnconf
  && enUnsup !== enUnconf
  && !/\p{Script=Han}/u.test(enUnsup)
  && !/\p{Script=Han}/u.test(enUnconf));

const paletteSrc = readFileSync('src/ComposerModelPalette.tsx', 'utf8').replace(/\r\n?/g, '\n');
const chatSrc = readFileSync('src/ChatScreen.tsx', 'utf8').replace(/\r\n?/g, '\n');
ck('ComposerModelPalette renders separate model/effort status testIDs and ChatScreen forwards switch receipts',
  paletteSrc.includes('model-palette-grok-model-status')
  && paletteSrc.includes('model-palette-grok-effort-status')
  && chatSrc.includes('grok_model_switch: matched.grok_model_switch')
  && chatSrc.includes('grok_reasoning_effort_switch: matched.grok_reasoning_effort_switch'));

console.log(`\n${pass}/${total} passed`);
if (pass !== total) process.exit(1);
