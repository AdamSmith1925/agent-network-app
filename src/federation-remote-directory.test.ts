// RFC-044 Phase 2 Client PR3 (#88) — Unit tests & contracts for Cross-Hub remote open node directory
// and human direct plain-text chat (`<alias>@<peer_name>`).
import { readFileSync } from 'node:fs';
import { setLanguagePreference, t } from './i18n';
import './i18n-federation';
import {
  FEDERATION_DIRECTORY_CAPABILITY,
  FEDERATION_HUMAN_CHAT_CAPABILITY,
  countFederationDirectoryNodes,
  federatedNodeStatusTone,
  federationDirectoryScopeKey,
  fetchFederationDirectory,
  filterFederationDirectoryPeers,
  isFederatedAlias,
  parseFederatedAlias,
  parseFederationDirectoryResponse,
  resolveFederatedChatPolicy,
  supportsFederationDirectory,
  supportsFederationHumanChat,
  type FederationDirectoryPeer,
} from './hub-federation';
import { onConversationReply, replyWakesConversation } from './reply-wake';
import type { HubConfig } from './api';

let pass = 0;
let total = 0;
const ck = (name: string, ok: boolean) => {
  total++;
  if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}`);
};

const CFG: HubConfig = {
  profileId: 'prof_1',
  serverUrl: 'https://hub-a.example.com/',
  token: 'utok_secret_value_123',
  networkId: 'net_1',
  username: 'alice',
};

// 1. Capability detection
ck('capabilities: supportsFederationDirectory detects federation_directory',
  supportsFederationDirectory([FEDERATION_DIRECTORY_CAPABILITY])
  && !supportsFederationDirectory(['node_owner_assign'])
  && !supportsFederationDirectory([])
  && !supportsFederationDirectory(null)
  && !supportsFederationDirectory(undefined));

ck('capabilities: supportsFederationHumanChat detects federation_human_chat',
  supportsFederationHumanChat([FEDERATION_DIRECTORY_CAPABILITY, FEDERATION_HUMAN_CHAT_CAPABILITY])
  && !supportsFederationHumanChat([FEDERATION_DIRECTORY_CAPABILITY])
  && !supportsFederationHumanChat(null));

// 2. Qualified alias parsing & recognition
ck('parseFederatedAlias parses valid Chinese & ASCII qualified aliases', (() => {
  const cn = parseFederatedAlias('公众号鸽@tm');
  const ascii = parseFederatedAlias('  writer-bot@hub_2-prod  ');
  return cn?.alias === '公众号鸽' && cn.peerName === 'tm' && cn.qualifiedAlias === '公众号鸽@tm'
    && ascii?.alias === 'writer-bot' && ascii.peerName === 'hub_2-prod' && ascii.qualifiedAlias === 'writer-bot@hub_2-prod'
    && isFederatedAlias('公众号鸽@tm');
})());

ck('parseFederatedAlias rejects local aliases, emails, wildcards, and malformed inputs',
  !isFederatedAlias('客户端鸽')
  && !isFederatedAlias('alice@example.com')
  && !isFederatedAlias('@tm')
  && !isFederatedAlias('foo@')
  && !isFederatedAlias('a@b@c')
  && !isFederatedAlias('bad alias@tm')
  && !isFederatedAlias('*@tm')
  && !isFederatedAlias('')
  && !isFederatedAlias(null));

// 3. Scope key isolation & secret hygiene
ck('federationDirectoryScopeKey isolates account/network/token switches without exposing raw token', (() => {
  const k1 = federationDirectoryScopeKey(CFG);
  const k2 = federationDirectoryScopeKey(CFG, 'net_2');
  const k3 = federationDirectoryScopeKey({ ...CFG, token: 'utok_other_456' });
  const k4 = federationDirectoryScopeKey({ ...CFG, serverUrl: 'https://hub-b.example.com' });
  return k1 !== k2 && k1 !== k3 && k1 !== k4 && !k1.includes('utok_secret_value_123');
})());

// 4. Status tone mapping
ck('federatedNodeStatusTone maps working/online/error/offline cleanly',
  federatedNodeStatusTone('working') === 'working'
  && federatedNodeStatusTone('running') === 'working'
  && federatedNodeStatusTone('online') === 'online'
  && federatedNodeStatusTone('idle') === 'online'
  && federatedNodeStatusTone('error') === 'error'
  && federatedNodeStatusTone('failed') === 'error'
  && federatedNodeStatusTone('offline') === 'offline'
  && federatedNodeStatusTone('unknown') === 'offline'
  && federatedNodeStatusTone(null) === 'offline');

// 5. Directory response parser
ck('parseFederationDirectoryResponse parses, deduplicates, sorts peers & nodes, and keeps partial errors', (() => {
  const parsed = parseFederationDirectoryResponse({
    ok: true,
    enabled: true,
    peers: [
      {
        peer_hub_id: 'hub_z',
        peer_name: 'zeta',
        status: 'active',
        fetched_at: '2027-01-01T12:00:00Z',
        error: 'directory_unavailable',
        nodes: [],
      },
      {
        peer_hub_id: 'hub_tm',
        peer_name: 'tm',
        status: 'active',
        fetched_at: '2027-01-01T12:00:00Z',
        error: null,
        nodes: [
          { alias: '离线节点', status: 'offline', qualified_alias: '离线节点@tm' },
          { alias: '公众号鸽', status: 'online', qualified_alias: '公众号鸽@tm' },
          { alias: '公众号鸽', status: 'online', qualified_alias: '公众号鸽@tm' },
          { alias: '值班猫', status: 'working' },
        ],
      },
    ],
  });
  if (!parsed || !parsed.enabled || parsed.peers.length !== 2) return false;
  const [tm, zeta] = parsed.peers;
  return tm.peer_name === 'tm'
    && tm.nodes.length === 3
    && tm.nodes[0].alias === '值班猫'
    && tm.nodes[0].qualified_alias === '值班猫@tm'
    && tm.nodes[1].alias === '公众号鸽'
    && tm.nodes[2].alias === '离线节点'
    && zeta.peer_name === 'zeta'
    && zeta.error === 'directory_unavailable'
    && zeta.nodes.length === 0;
})());

ck('parseFederationDirectoryResponse handles disabled and invalid payloads cleanly', (() => {
  const disabled = parseFederationDirectoryResponse({ ok: true, enabled: false, peers: [] });
  const bad1 = parseFederationDirectoryResponse({ ok: false, error: 'boom' });
  const bad2 = parseFederationDirectoryResponse({ ok: true, enabled: true });
  return disabled?.enabled === false && disabled.peers.length === 0 && bad1 === null && bad2 === null;
})());

// 6. Search & filtering pure functions
const SAMPLE_PEERS: FederationDirectoryPeer[] = [
  {
    peer_hub_id: 'hub_tm',
    peer_name: 'tm',
    status: 'active',
    fetched_at: '2027-01-01T12:00:00Z',
    error: null,
    nodes: [
      { alias: '公众号鸽', status: 'online', qualified_alias: '公众号鸽@tm' },
      { alias: '研究猫', status: 'offline', qualified_alias: '研究猫@tm' },
    ],
  },
  {
    peer_hub_id: 'hub_empty',
    peer_name: 'silent-hub',
    status: 'active',
    fetched_at: '2027-01-01T12:00:00Z',
    error: null,
    nodes: [],
  },
  {
    peer_hub_id: 'hub_down',
    peer_name: 'partner-down',
    status: 'active',
    fetched_at: null,
    error: 'directory_unavailable',
    nodes: [],
  },
];

ck('filterFederationDirectoryPeers hides empty healthy peers and keeps unavailable peers when unfiltered', (() => {
  const res = filterFederationDirectoryPeers(SAMPLE_PEERS, '');
  return res.length === 2
    && res[0].peer_name === 'tm'
    && res[1].peer_name === 'partner-down'
    && countFederationDirectoryNodes(res) === 2;
})());

ck('filterFederationDirectoryPeers matches by alias, custom matcher (pinyin), qualified_alias, and peer_name', (() => {
  const customMatch = (text: string, q: string) =>
    text.toLowerCase().includes(q.trim().toLowerCase()) || (text === '公众号鸽' && q.toLowerCase() === 'gzhg');
  const byAlias = filterFederationDirectoryPeers(SAMPLE_PEERS, '公众号', customMatch);
  const byCustom = filterFederationDirectoryPeers(SAMPLE_PEERS, 'gzhg', customMatch);
  const byQualified = filterFederationDirectoryPeers(SAMPLE_PEERS, '公众号鸽@tm', customMatch);
  const byPeer = filterFederationDirectoryPeers(SAMPLE_PEERS, 'tm', customMatch);
  const byUnavailablePeer = filterFederationDirectoryPeers(SAMPLE_PEERS, 'partner-down', customMatch);
  const byNone = filterFederationDirectoryPeers(SAMPLE_PEERS, 'nonexistent-xyz', customMatch);
  return byAlias.length === 1 && byAlias[0].nodes.length === 1 && byAlias[0].nodes[0].alias === '公众号鸽'
    && byCustom.length === 1 && byCustom[0].nodes.length === 1 && byCustom[0].nodes[0].alias === '公众号鸽'
    && byQualified.length === 1 && byQualified[0].nodes[0].qualified_alias === '公众号鸽@tm'
    && byPeer.length === 1 && byPeer[0].nodes.length === 2
    && byUnavailablePeer.length === 1 && byUnavailablePeer[0].error === 'directory_unavailable'
    && byNone.length === 0;
})());

// 7. ChatScreen policy matrix
ck('resolveFederatedChatPolicy keeps all local controls enabled for local aliases', (() => {
  const p = resolveFederatedChatPolicy('客户端鸽', { capabilitiesLoaded: false, capabilities: [] });
  return !p.isFederated
    && p.canSendPlainText
    && !p.showUpgradeNotice
    && p.allowAttachments
    && p.allowVoiceInput
    && p.allowVoiceCall
    && p.allowModelPicker
    && p.allowVariantPicker
    && p.allowNodeInfoPanel
    && p.allowLocalProbes
    && p.allowToolRail
    && p.allowOnlyMe
    && p.allowLiveStream
    && p.allowSlashAndMention;
})());

ck('resolveFederatedChatPolicy disables all local controls & shows upgrade notice when federation_human_chat is absent', (() => {
  const loading = resolveFederatedChatPolicy('公众号鸽@tm', { capabilitiesLoaded: false, capabilities: [] });
  const unsupported = resolveFederatedChatPolicy('公众号鸽@tm', {
    capabilitiesLoaded: true,
    capabilities: [FEDERATION_DIRECTORY_CAPABILITY],
  });
  const supported = resolveFederatedChatPolicy('公众号鸽@tm', {
    capabilitiesLoaded: true,
    capabilities: [FEDERATION_DIRECTORY_CAPABILITY, FEDERATION_HUMAN_CHAT_CAPABILITY],
  });
  const localDisabled = (p: ReturnType<typeof resolveFederatedChatPolicy>) =>
    p.isFederated && p.peerName === 'tm' && p.remoteAlias === '公众号鸽' && p.qualifiedAlias === '公众号鸽@tm'
    && !p.allowAttachments && !p.allowVoiceInput && !p.allowVoiceCall
    && !p.allowModelPicker && !p.allowVariantPicker && !p.allowNodeInfoPanel
    && !p.allowLocalProbes && !p.allowToolRail && !p.allowOnlyMe
    && !p.allowLiveStream && !p.allowSlashAndMention;

  return localDisabled(loading) && loading.capabilityLoading && !loading.showUpgradeNotice && !loading.canSendPlainText
    && localDisabled(unsupported) && !unsupported.capabilityLoading && unsupported.showUpgradeNotice && !unsupported.canSendPlainText
    && localDisabled(supported) && !supported.capabilityLoading && !supported.showUpgradeNotice && supported.canSendPlainText;
})());

// 8. SSE wake compatibility for qualified federated aliases
ck('replyWakesConversation wakes federated chat on new_reply by qualified alias or shown task_id',
  replyWakesConversation({ type: 'new_reply', from: '公众号鸽@tm', task_id: 't_1' }, '公众号鸽@tm')
  && replyWakesConversation({ type: 'new_reply', from: 'other', task_id: 't_shown' }, '公众号鸽@tm', id => id === 't_shown')
  && !replyWakesConversation({ type: 'new_reply', from: 'other', task_id: 't_unseen' }, '公众号鸽@tm', () => false));

// 9. Bilingual i18n copy check
ck('i18n-federation renders bilingual remote directory & chat upgrade copy', (() => {
  setLanguagePreference('zh');
  const zhGroup = t('federation.directoryGroupHeader', { peer: 'tm' });
  const zhBadge = t('federation.chatHeaderBadge', { peer: 'tm' });
  const zhUpgrade = t('federation.humanChatUnsupportedTitle');
  const zhUnavailable = t('federation.directoryUnavailable');
  setLanguagePreference('en');
  const enGroup = t('federation.directoryGroupHeader', { peer: 'tm' });
  const enBadge = t('federation.chatHeaderBadge', { peer: 'tm' });
  const enUpgrade = t('federation.humanChatUnsupportedTitle');
  const enUnavailable = t('federation.directoryUnavailable');
  setLanguagePreference('zh');
  return zhGroup === '跨 Hub · tm'
    && enGroup === 'Cross-Hub · tm'
    && zhBadge === '外部 Hub · tm'
    && enBadge === 'External Hub · tm'
    && zhUpgrade.includes('直聊')
    && enUpgrade.toLowerCase().includes('cross-hub')
    && zhUnavailable.length > 0
    && enUnavailable.length > 0;
})());

// 10. HTTP adapter tests
async function runAsync() {
  const calls: Array<{ url: string; method: string; auth?: string }> = [];
  const makeFetch = (handler: (url: string) => { status: number; body: unknown }): typeof fetch =>
    (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, method: init?.method ?? 'GET', auth: hdrs.Authorization });
      const res = handler(url);
      return new Response(JSON.stringify(res.body), {
        status: res.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

  const okRes = await fetchFederationDirectory(CFG, 'net_1', {
    fetchImpl: makeFetch(() => ({
      status: 200,
      body: {
        ok: true,
        enabled: true,
        peers: [
          {
            peer_hub_id: 'hub_tm',
            peer_name: 'tm',
            status: 'active',
            fetched_at: '2027-01-01T12:00:00Z',
            error: null,
            nodes: [{ alias: '公众号鸽', status: 'online', qualified_alias: '公众号鸽@tm' }],
          },
        ],
      },
    })),
  });
  ck('fetchFederationDirectory sends Bearer header & network_id query (no refresh by default)',
    okRes.ok
    && okRes.data.enabled
    && okRes.data.peers.length === 1
    && calls[0].url === 'https://hub-a.example.com/api/federation/directory?network_id=net_1'
    && calls[0].auth === 'Bearer utok_secret_value_123'
    && !calls[0].url.includes('token='));

  const refreshRes = await fetchFederationDirectory(CFG, 'net_1', {
    refresh: true,
    fetchImpl: makeFetch(() => ({ status: 200, body: { ok: true, enabled: true, peers: [] } })),
  });
  ck('fetchFederationDirectory appends refresh=1 when refresh=true',
    refreshRes.ok && calls[1].url === 'https://hub-a.example.com/api/federation/directory?network_id=net_1&refresh=1');

  const oldHubRes = await fetchFederationDirectory(CFG, 'net_1', {
    fetchImpl: makeFetch(() => ({ status: 404, body: { ok: false, error: 'not_found' } })),
  });
  ck('fetchFederationDirectory degrades old Hub 404 cleanly to code=disabled',
    !oldHubRes.ok && oldHubRes.code === 'disabled');

  const ntokRes = await fetchFederationDirectory({ ...CFG, token: 'ntok_node_token' }, 'net_1', {
    fetchImpl: makeFetch(() => ({ status: 200, body: { ok: true, enabled: true, peers: [] } })),
  });
  ck('fetchFederationDirectory blocks ntok_ tokens before hitting network',
    !ntokRes.ok && ntokRes.code === 'forbidden');

  const missingNetRes = await fetchFederationDirectory(CFG, '', {
    fetchImpl: makeFetch(() => ({ status: 200, body: { ok: true, enabled: true, peers: [] } })),
  });
  ck('fetchFederationDirectory rejects empty network_id',
    !missingNetRes.ok && missingNetRes.code === 'invalid');

  // 11. Source wiring contracts & live SSE wake verification
  let sseWoke = 0;
  let emitSse: ((ev: any) => void) | null = null;
  const offReply = onConversationReply(
    CFG,
    'node@peer',
    () => { sseWoke++; },
    {
      coalesceMs: 0,
      open: (_cfg, _netId, handlers) => {
        emitSse = handlers.onEvent;
        return () => { emitSse = null; };
      },
    },
  );
  emitSse?.({ type: 'new_reply', from: 'node@peer', to: 'alice', task_id: 't_fed_1' });
  await new Promise(resolve => setTimeout(resolve, 15));
  offReply();

  const agentsSrc = readFileSync(new URL('./AgentsScreen.tsx', import.meta.url), 'utf8');
  const chatSrc = readFileSync(new URL('./ChatScreen.tsx', import.meta.url), 'utf8');
  const dirSrc = readFileSync(new URL('./FederatedDirectorySection.tsx', import.meta.url), 'utf8');
  const composerSrc = readFileSync(new URL('./ComposerRowParts.tsx', import.meta.url), 'utf8');

  const replyEffectIdx = chatSrc.indexOf('onConversationReply(cfg, alias,');
  const replyEffectWindow = replyEffectIdx > 0 ? chatSrc.slice(Math.max(0, replyEffectIdx - 120), replyEffectIdx + 80) : '';
  ck('ChatScreen onConversationReply SSE wake is never gated by allowLocalProbes and responds to from="node@peer"',
    sseWoke === 1
    && replyEffectIdx > 0
    && replyEffectWindow.includes('if (!foreground) return;')
    && !replyEffectWindow.includes('allowLocalProbes'));

  ck('AgentsScreen gates directory on supportsFederationDirectory, clears on scope switch, and avoids short polling',
    agentsSrc.includes('supportsFederationDirectory')
    && agentsSrc.includes('federationDirectoryScopeKey')
    && agentsSrc.includes('<FederatedDirectorySection')
    && !agentsSrc.includes('usePoll(refreshFederationDirectory'));

  ck('FederatedDirectorySection renders peer header, @peer pill, status dot, and unavailable retry',
    dirSrc.includes("t('federation.directoryGroupHeader'")
    && dirSrc.includes('fed-dir-unavailable-')
    && dirSrc.includes('fed-dir-retry-')
    && dirSrc.includes('@{peer.peer_name}'));

  ck('ChatScreen wires resolveFederatedChatPolicy, header badge, upgrade banner, and plain-text send guard',
    chatSrc.includes('resolveFederatedChatPolicy')
    && chatSrc.includes('testID="chat-header-federation-badge"')
    && chatSrc.includes('testID="chat-federation-upgrade-banner"')
    && chatSrc.includes('fedPolicy.canSendPlainText')
    && chatSrc.includes('fedPolicy.allowNodeInfoPanel')
    && chatSrc.includes('hidePlus={!fedPolicy.allowAttachments}')
    && composerSrc.includes('hidePlus = false')
    && composerSrc.includes('const sendDisabled = rawSendDisabled || sendBlocked;'));

  console.log(`\nfederation remote directory: ${pass}/${total} passed`);
  process.exit(pass === total ? 0 : 1);
}

void runAsync();
