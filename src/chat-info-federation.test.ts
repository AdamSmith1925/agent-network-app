// #86 (parent #34) — Chat Info per-node Cross-Hub Federation whitelist entry & modal tests:
// 1. Pure anti-overwrite whitelist toggle (toggleAliasInPeerRoute), summary, and sorting helpers.
// 2. Chat Info row placement (right after owner, before login rows), icon visual, and bilingual i18n.
// 3. Single-direction PUT contract & ChatScreen wiring contracts (CRLF-safe).
// 4. Live React render test for NodeFederationModal (when running under Bun with bun:test).
import { readFileSync } from 'node:fs';
import { chatInfoGroups, chatInfoRowVisual } from './chat-info-model';
import { chatTranslations } from './i18n-chat';
import { setLanguagePreference, t } from './i18n';
import './i18n-federation';
import {
  nodePeerRouteFlags,
  sortFederationPeersForNode,
  summarizeNodeFederation,
  toggleAliasInPeerRoute,
  updateFederationPeerSingleRoute,
  type FederationPeer,
} from './hub-federation';

let p = 0, total = 0;
const ck = (name: string, ok: boolean, detail?: unknown) => {
  total++;
  if (ok) { p++; console.log(`✓ ${name}`); }
  else { console.log(`✗ ${name}${detail === undefined ? '' : ` (${JSON.stringify(detail)})`}`); }
};

const makePeer = (
  peer_id: string,
  peer_name: string,
  status: FederationPeer['status'],
  exposed_aliases: string[] = [],
  allowed_senders: string[] = [],
): FederationPeer => ({
  peer_id,
  peer_hub_id: `hub_${peer_id}`,
  peer_name,
  management_network_id: 'net_1',
  base_url: `https://${peer_name}.example.com`,
  public_key: 'pk',
  key_id: 'kid',
  fingerprint: 'a'.repeat(64),
  status,
  requests_per_minute: 60,
  routes: [
    { direction: 'inbound', exposed_aliases, allowed_senders: [] },
    { direction: 'outbound', exposed_aliases: [], allowed_senders },
  ],
});

// 1. Pure anti-overwrite whitelist toggle
{
  const others = ['总负责猫', '通信鸽'];
  const added = toggleAliasInPeerRoute(others, '客户端鸽', true);
  ck('toggleAliasInPeerRoute adds target alias without touching existing nodes',
    JSON.stringify(added) === JSON.stringify(['总负责猫', '通信鸽', '客户端鸽'])
    && JSON.stringify(others) === JSON.stringify(['总负责猫', '通信鸽']));

  const idempotent = toggleAliasInPeerRoute(added, '客户端鸽', true);
  ck('toggleAliasInPeerRoute is idempotent when alias is already enabled',
    JSON.stringify(idempotent) === JSON.stringify(['总负责猫', '通信鸽', '客户端鸽']));

  const removed = toggleAliasInPeerRoute(['总负责猫', '客户端鸽', '通信鸽'], '客户端鸽', false);
  ck('toggleAliasInPeerRoute removes ONLY target alias, preserving all other nodes',
    JSON.stringify(removed) === JSON.stringify(['总负责猫', '通信鸽']));

  const absent = toggleAliasInPeerRoute(others, '客户端鸽', false);
  ck('toggleAliasInPeerRoute leaves list intact when disabling an absent alias',
    JSON.stringify(absent) === JSON.stringify(['总负责猫', '通信鸽']));

  const emptyAlias = toggleAliasInPeerRoute(['  总负责猫 ', '总负责猫'], '   ', true);
  ck('toggleAliasInPeerRoute dedupes/trims and ignores blank alias',
    JSON.stringify(emptyAlias) === JSON.stringify(['总负责猫']));
}

// 2. Summary, flags, and peer sorting
{
  const peers = [
    makePeer('p_rev', 'revoked-hub', 'revoked', ['客户端鸽'], ['客户端鸽']),
    makePeer('p_sus', 'paused-hub', 'suspended', ['客户端鸽'], []),
    makePeer('p_act_b', 'tm', 'active', ['客户端鸽', '通信鸽'], []),
    makePeer('p_act_a', 'alpha', 'active', ['通信鸽'], ['客户端鸽']),
    makePeer('p_act_c', 'zeta', 'active', ['通信鸽'], ['总负责猫']),
  ];
  const flagsTm = nodePeerRouteFlags(peers[2], '客户端鸽');
  const flagsAlpha = nodePeerRouteFlags(peers[3], '客户端鸽');
  ck('nodePeerRouteFlags inspects inbound & outbound independently for current alias',
    flagsTm.inbound === true && flagsTm.outbound === false
    && flagsAlpha.inbound === false && flagsAlpha.outbound === true);

  const sum = summarizeNodeFederation(peers, '客户端鸽');
  ck('summarizeNodeFederation counts only active peers where alias is enabled',
    sum.totalPeerCount === 5
    && sum.activePeerCount === 3
    && sum.configuredPeerCount === 2
    && sum.inboundPeerCount === 1
    && sum.outboundPeerCount === 1, sum);

  const sumNone = summarizeNodeFederation(peers, '未配置节点');
  ck('summarizeNodeFederation returns 0 configured when alias is absent from all active peers',
    sumNone.configuredPeerCount === 0 && sumNone.activePeerCount === 3);

  const sorted = sortFederationPeersForNode(peers);
  ck('sortFederationPeersForNode puts active peers first, then suspended, then revoked',
    JSON.stringify(sorted.map(x => x.peer_id)) === JSON.stringify(['p_act_a', 'p_act_b', 'p_act_c', 'p_sus', 'p_rev']));
}

// 3. Chat Info model placement, visual icon, and bilingual i18n
{
  const base = {
    alias: '客户端鸽',
    canOpenNode: true,
    hasRulesTarget: false,
    skillsCapable: false,
    secretsCapable: false,
  };
  const withFed = chatInfoGroups({
    ...base,
    department: { label: '客户端团队' },
    owner: { label: 'admin', editable: true },
    federation: { detail: '已配 2 个 Hub', note: '已保存' },
    agyLogin: { state: 'logged_in', detail: '已登录' },
  });
  const head = withFed[0] ?? [];
  ck('federation row sits immediately after owner and before login rows',
    head.map(r => r.key).join(',') === 'node,department,owner,federation,agyLogin',
    head.map(r => r.key));
  const fedRow = head.find(r => r.key === 'federation');
  ck('federation row carries detail and saved note as clickable link',
    fedRow?.kind === 'link' && fedRow.detail === '已配 2 个 Hub' && fedRow.note === '已保存' && fedRow.readonly !== true);

  const withoutFed = chatInfoGroups({
    ...base,
    department: { label: '客户端团队' },
    owner: { label: 'admin', editable: true },
  });
  ck('omitting federation produces no federation row (graceful hide for non-admin / old Hub / disabled)',
    !(withoutFed[0] ?? []).some(r => r.key === 'federation'));

  const vis = chatInfoRowVisual('federation');
  ck('federation row uses globe-outline accent visual aligned with owner/department',
    vis.icon === 'globe-outline' && vis.tone === 'accent', vis);

  const chatTr = (chatTranslations as Record<string, readonly [string, string]>)['chat.info.federation'];
  ck('i18n-chat defines bilingual chat.info.federation',
    Array.isArray(chatTr) && chatTr[0] === '跨 Hub 联邦' && chatTr[1] === 'Cross-Hub Federation', chatTr);

  setLanguagePreference('zh');
  const zhSum = t('federation.nodeSummaryConfigured', { count: 2 });
  const zhNone = t('federation.nodeSummaryNone');
  const zhTitle = t('federation.nodeModalTitle', { alias: '客户端鸽' });
  setLanguagePreference('en');
  const enSum = t('federation.nodeSummaryConfigured', { count: 2 });
  const enNone = t('federation.nodeSummaryNone');
  const enTitle = t('federation.nodeModalTitle', { alias: 'client-pigeon' });
  const enIn = t('federation.nodeInboundLabel');
  const enOut = t('federation.nodeOutboundLabel');
  setLanguagePreference('zh');
  ck('i18n-federation renders bilingual node federation copy cleanly',
    zhSum === '已配 2 个 Hub'
    && zhNone === '未配置'
    && zhTitle === '跨 Hub 联邦 · 客户端鸽'
    && enSum === '2 Hub(s) configured'
    && enNone === 'Not configured'
    && enTitle === 'Cross-Hub Federation · client-pigeon'
    && !/\p{Script=Han}/u.test(`${enSum}${enNone}${enTitle}${enIn}${enOut}`));
}

// 4. Single-direction PUT contract (never touches opposite direction, never sends token in query)
{
  const calls: Array<{ url: string; method: string; auth: string; body: any }> = [];
  const mockFetch = (async (url: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({
      url,
      method: String(init?.method ?? 'GET'),
      auth: headers.Authorization ?? '',
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true }),
    } as unknown as Response;
  }) as any;

  const cfg = { serverUrl: 'https://hub-a.example.com', token: 'utok_admin', networkId: 'net_1' } as any;
  const resIn = await updateFederationPeerSingleRoute(cfg, 'net_1', 'peer_tm', 'inbound', ['通信鸽', '客户端鸽'], { fetchImpl: mockFetch });
  const resOut = await updateFederationPeerSingleRoute(cfg, 'net_1', 'peer_tm', 'outbound', ['客户端鸽'], { fetchImpl: mockFetch });
  ck('updateFederationPeerSingleRoute sends strict single-direction PUT with Bearer auth',
    resIn.ok && resOut.ok
    && calls.length === 2
    && calls[0].method === 'PUT'
    && calls[0].url === 'https://hub-a.example.com/api/federation/peers/peer_tm/routes'
    && calls[0].auth === 'Bearer utok_admin'
    && calls[0].body.direction === 'inbound'
    && JSON.stringify(calls[0].body.exposed_aliases) === JSON.stringify(['通信鸽', '客户端鸽'])
    && JSON.stringify(calls[0].body.allowed_senders) === '[]'
    && calls[1].body.direction === 'outbound'
    && JSON.stringify(calls[1].body.exposed_aliases) === '[]'
    && JSON.stringify(calls[1].body.allowed_senders) === JSON.stringify(['客户端鸽']));
}

// 5. Source wiring contracts (CRLF-safe)
{
  const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
  const screen = read('./ChatScreen.tsx');
  const modal = read('./NodeFederationModal.tsx');
  ck('ChatScreen gates federation probe on canManageFederation, resets on switch, and mounts NodeFederationModal',
    screen.includes('canManageFederation(me, fedNetworkId)')
    && screen.includes('fetchFederationPeers(fedCfg, fedNetworkId)')
    && screen.includes('setFedInfo(null); setFedNote(null); setFedModalOpen(false); fedReturnInfoRef.current = false;')
    && screen.includes("case 'federation':")
    && screen.includes('<NodeFederationModal')
    && /suppressDismiss=\{[^}]*fedModalOpen/.test(screen));

  ck('NodeFederationModal uses DialogFrame + AppSwitch and re-fetches peers before toggling single alias',
    modal.includes('<DialogFrame')
    && !modal.includes('<Modal')
    && modal.includes('<AppSwitch')
    && modal.includes('fetchFederationPeers(cfg, networkId)')
    && modal.includes('toggleAliasInPeerRoute(')
    && modal.includes('updateFederationPeerSingleRoute('));
}

// 6. Live React modal interaction test under Bun (bun:test mock.module)
if (typeof (globalThis as { Bun?: unknown }).Bun !== 'undefined') {
  const { mock } = await import('bun:test');
  const { act, createElement, useLayoutEffect } = await import('react');
  const { createRoot } = await import('react-dom/client');

  const noop = () => null;
  const doc = { addEventListener: noop };
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, window: { document: doc, HTMLIFrameElement: class {} } });
  const root = createRoot({ nodeType: 1, tagName: 'DIV', ownerDocument: doc, addEventListener: noop } as unknown as Element);

  type Captured = { testID: string; value?: boolean; disabled?: boolean; onValueChange?: (v: boolean) => void };
  const switches = new Map<string, Captured>();
  const passthrough = ({ children }: { children?: any }) => children ?? null;
  const captureSwitch = (props: Captured) => {
    useLayoutEffect(() => {
      switches.set(props.testID, props);
      return () => { switches.delete(props.testID); };
    });
    return null;
  };

  mock.module('react-native', () => ({
    Platform: { OS: 'ios' },
    StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
    ActivityIndicator: noop,
    Pressable: passthrough,
    View: passthrough,
  }));
  mock.module('./DialogFrame', () => ({ default: passthrough }));
  mock.module('./AppSwitch', () => ({ AppSwitch: captureSwitch }));
  mock.module('./ui-text', () => ({ Text: noop }));
  mock.module('./icons', () => ({ Ionicons: noop }));

  // Simulate another admin concurrently adding '外部新增节点' on Hub before our toggle fires!
  let serverPeers: FederationPeer[] = [
    makePeer('p_tm', 'tm', 'active', ['总负责猫'], ['总负责猫']),
    makePeer('p_old', 'old-hub', 'suspended', ['总负责猫'], []),
  ];
  const putBodies: any[] = [];
  let peerFetchCount = 0;
  mock.module('./app-fetch', () => ({
    appFetch: async (url: string, init?: RequestInit) => {
      const method = String(init?.method ?? 'GET');
      if (method === 'GET' && url.includes('/api/federation/peers')) {
        peerFetchCount++;
        // On the pre-write re-fetch, simulate a concurrent edit adding '并发节点' on the server
        if (peerFetchCount === 2) {
          serverPeers = [
            makePeer('p_tm', 'tm', 'active', ['总负责猫', '并发节点'], ['总负责猫']),
            makePeer('p_old', 'old-hub', 'suspended', ['总负责猫'], []),
          ];
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, peers: serverPeers }) };
      }
      if (method === 'PUT' && url.includes('/api/federation/peers/p_tm/routes')) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        putBodies.push(body);
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) };
      }
      return { ok: false, status: 404, text: async () => '{}' };
    },
  }));

  const { default: NodeFederationModal } = await import('./NodeFederationModal');
  const updatedSnapshots: FederationPeer[][] = [];
  const cfg = { serverUrl: 'https://hub-a.example.com', token: 'utok_admin', networkId: 'net_1' } as any;

  await act(async () => {
    root.render(createElement(NodeFederationModal, {
      cfg,
      networkId: 'net_1',
      alias: '客户端鸽',
      initialPeers: serverPeers,
      onClose: noop,
      onPeersUpdated: next => { updatedSnapshots.push(next); },
    }));
  });

  ck('NodeFederationModal renders inbound/outbound switches for active peer only (suspended is read-only)',
    switches.has('node-fed-inbound-p_tm')
    && switches.has('node-fed-outbound-p_tm')
    && !switches.has('node-fed-inbound-p_old'));

  await act(async () => {
    switches.get('node-fed-inbound-p_tm')!.onValueChange!(true);
  });

  ck('toggling inbound re-fetches latest peers and preserves concurrently added nodes on PUT',
    putBodies.length === 1
    && putBodies[0].direction === 'inbound'
    && JSON.stringify(putBodies[0].exposed_aliases) === JSON.stringify(['总负责猫', '并发节点', '客户端鸽'])
    && JSON.stringify(putBodies[0].allowed_senders) === '[]'
    && updatedSnapshots.length >= 1
    && nodePeerRouteFlags(updatedSnapshots[updatedSnapshots.length - 1].find(x => x.peer_id === 'p_tm'), '客户端鸽').inbound === true);

  await act(async () => { root.unmount(); });
}

console.log(`\nchat info federation: ${p}/${total} passed`);
process.exit(p === total ? 0 : 1);
