// 桌面设置单独开窗口与多窗口账号上下文绑定回归测试。ck 风格，自执行。run: bun src/desktop-settings-window.test.ts
import { readFileSync } from 'node:fs';
import {
  MAIN_WINDOW_LABEL,
  SETTINGS_SESSION_EVENT,
  SETTINGS_WINDOW_LABEL,
  getCurrentWindowSettingsContext,
  loadSessionForWindow,
  requestedSettingsCategory,
  requestedSettingsOwnerWindow,
  requestedSettingsProfileId,
  requestedSettingsWindow,
  resolveSettingsWindowContext,
  sameSessionSnapshot,
  setCurrentWindowSettingsContext,
  settingsWindowUrl,
  shouldApplySessionEvent,
  shouldUseBorrowedProfileSwitch,
} from './desktop-settings-window';

let p = 0, t = 0;
const ck = (name: string, cond: boolean) => { t++; if (cond) { p++; console.log(`PASS: ${name}`); } else console.log(`FAIL: ${name}`); };
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n?/g, '\n');

ck('地址只在 settings=1 时算设置窗', requestedSettingsWindow('?settings=1') && !requestedSettingsWindow('?chat=a'));
ck('分类写进地址，认不出的丢掉', settingsWindowUrl('voice') === '/?settings=1&category=voice' && settingsWindowUrl('nope') === '/?settings=1');
ck('从地址读回分类', requestedSettingsCategory('?settings=1&category=voice') === 'voice' && requestedSettingsCategory('?settings=1&category=nope') === null);
ck('窗口标签是固定的 settings', SETTINGS_WINDOW_LABEL === 'settings');
ck('会话事件名稳定', SETTINGS_SESSION_EVENT === 'anet-session-changed');

// #102: URL 携带触发窗口的 profileId 与 ownerWindow（只含路由标识，绝不含凭据）
const ctxUrl = settingsWindowUrl('account', 'changePassword', { profileId: 'prof_anet', ownerWindow: 'workspace-abc123' });
ck('#102: settingsWindowUrl 写入触发窗口的 profile 与 ownerWindow',
  ctxUrl === '/?settings=1&category=account&detail=changePassword&profile=prof_anet&ownerWindow=workspace-abc123'
  && !ctxUrl.includes('token'));
ck('#102: 从设置窗 URL 读回 profile 与 ownerWindow（非设置窗返回 null，且过滤自指向 settings）',
  requestedSettingsProfileId(ctxUrl.slice(1)) === 'prof_anet'
  && requestedSettingsOwnerWindow(ctxUrl.slice(1)) === 'workspace-abc123'
  && requestedSettingsProfileId('?workspace=prof_anet') === null
  && requestedSettingsOwnerWindow('?settings=1&ownerWindow=settings') === null);

// #102: 窗口级上下文登记与解析（主窗 / 多开工作区窗 / 显式覆盖）
setCurrentWindowSettingsContext({ profileId: 'prof_anet', ownerWindow: 'workspace-abc123' });
ck('#102: setCurrentWindowSettingsContext 记住当前窗口账号与窗口标识',
  getCurrentWindowSettingsContext().profileId === 'prof_anet'
  && getCurrentWindowSettingsContext().ownerWindow === 'workspace-abc123'
  && resolveSettingsWindowContext(undefined, 'main').profileId === 'prof_anet'
  && resolveSettingsWindowContext(undefined, 'main').ownerWindow === 'workspace-abc123');
ck('#102: 显式覆盖上下文优先于模块登记状态，且不允许把 settings 自己当 ownerWindow',
  resolveSettingsWindowContext({ profileId: 'prof_tm', ownerWindow: 'workspace-tm' }, 'main').profileId === 'prof_tm'
  && resolveSettingsWindowContext({ profileId: 'prof_tm', ownerWindow: 'workspace-tm' }, 'main').ownerWindow === 'workspace-tm'
  && resolveSettingsWindowContext({ profileId: null, ownerWindow: SETTINGS_WINDOW_LABEL }, 'main').ownerWindow === MAIN_WINDOW_LABEL
  && resolveSettingsWindowContext({ profileId: null, ownerWindow: SETTINGS_WINDOW_LABEL }, 'main').profileId === null);
setCurrentWindowSettingsContext(null);

// #6803: bidirectional session sync loop guards
const snapA = { profileId: 'p1', serverUrl: 'https://hub.example.com', token: 'tok_1', networkId: 'net_1' };
const snapA2 = { profileId: 'p1', serverUrl: 'https://hub.example.com', token: 'tok_1', networkId: 'net_1' };
const snapTokenChanged = { ...snapA, token: 'tok_2' };
const snapNetChanged = { ...snapA, networkId: 'net_2' };
ck('相同会话快照短路防自激', sameSessionSnapshot(snapA, snapA2) && sameSessionSnapshot(null, undefined));
ck('令牌或网络变化必须识别为不同会话', !sameSessionSnapshot(snapA, snapTokenChanged) && !sameSessionSnapshot(snapA, snapNetChanged) && !sameSessionSnapshot(snapA, null));
ck('忽略本窗口发出的会话事件，接收另一侧窗口或旧格式事件',
  !shouldApplySessionEvent('settings', { source: 'settings' })
  && !shouldApplySessionEvent('main', { source: 'main' })
  && shouldApplySessionEvent('settings', { source: 'main' })
  && shouldApplySessionEvent('main', { source: 'settings' })
  && shouldApplySessionEvent('settings', undefined));

// #102: 多窗口定向路由与隔离（防止主窗与工作区窗互相串号或被拉回本机工作区）
ck('#102: 绑定到工作区窗的设置窗忽略主窗的普通切号事件，但响应所属工作区窗的切号',
  !shouldApplySessionEvent(SETTINGS_WINDOW_LABEL, { source: 'main', targetWindow: SETTINGS_WINDOW_LABEL, profileId: 'local-workspace', explicitProfile: true }, 'workspace-anet')
  && shouldApplySessionEvent(SETTINGS_WINDOW_LABEL, { source: 'workspace-anet', targetWindow: SETTINGS_WINDOW_LABEL, profileId: 'prof_tm', explicitProfile: true }, 'workspace-anet'));
ck('#102: 从另一主/工作区窗口再次点击设置 ⚙️（携带 ownerWindow rebind）时，设置窗立即切换绑定上下文',
  shouldApplySessionEvent(SETTINGS_WINDOW_LABEL, { source: 'main', targetWindow: SETTINGS_WINDOW_LABEL, ownerWindow: 'main', profileId: 'local-workspace', explicitProfile: true }, 'workspace-anet')
  && shouldApplySessionEvent(SETTINGS_WINDOW_LABEL, { source: 'workspace-tm', targetWindow: SETTINGS_WINDOW_LABEL, ownerWindow: 'workspace-tm', profileId: 'prof_tm', explicitProfile: true }, 'main'));
ck('#102: 设置窗内切号只影响其绑定的目标窗口，不污染主窗或其他工作区窗',
  shouldApplySessionEvent('workspace-anet', { source: SETTINGS_WINDOW_LABEL, targetWindow: 'workspace-anet', profileId: 'prof_tm', explicitProfile: true })
  && !shouldApplySessionEvent('main', { source: SETTINGS_WINDOW_LABEL, targetWindow: 'workspace-anet', profileId: 'prof_tm', explicitProfile: true })
  && !shouldApplySessionEvent('workspace-other', { source: SETTINGS_WINDOW_LABEL, targetWindow: 'workspace-anet', profileId: 'prof_tm', explicitProfile: true })
  && !shouldApplySessionEvent('workspace-anet', { source: SETTINGS_WINDOW_LABEL })
  && !shouldApplySessionEvent('main', { source: 'workspace-anet' }));

// #102: 切换账号策略（借用 vs 全局切换）
ck('#102: 绑定到工作区窗的设置窗切号走借用模式（不改主窗全局 active_profile_id），绑定主窗走全局切换',
  shouldUseBorrowedProfileSwitch({ isWorkspaceWindow: true, isSettingsWindow: false }) === true
  && shouldUseBorrowedProfileSwitch({ isWorkspaceWindow: false, isSettingsWindow: true, settingsOwnerWindow: 'workspace-anet' }) === true
  && shouldUseBorrowedProfileSwitch({ isWorkspaceWindow: false, isSettingsWindow: true, settingsOwnerWindow: 'main' }) === false
  && shouldUseBorrowedProfileSwitch({ isWorkspaceWindow: false, isSettingsWindow: false }) === false);

// #102: 按绑定 profileId 精确加载会话，绝不在多开工作区窗中静默回退到本机工作区
type StubCfg = { profileId: string; serverUrl: string; token: string };
const localCfg: StubCfg = { profileId: 'local-workspace', serverUrl: 'http://127.0.0.1:9202', token: 'tok_local' };
const anetCfg: StubCfg = { profileId: 'prof_anet', serverUrl: 'https://a.hub.example', token: 'tok_anet' };

async function runAsyncChecks() {
  const loadedFromWorkspace = await loadSessionForWindow('prof_anet', 'workspace-anet', {
    loadProfile: async id => {
      if (id === 'prof_anet') return anetCfg;
      throw new Error('not found');
    },
    loadActive: async () => localCfg,
    sessionIdOf: c => c?.profileId,
  });
  ck('#102: 磁盘全局为本机工作区时，工作区窗打开设置仍精确加载触发窗口的 ANet 账号',
    loadedFromWorkspace?.profileId === 'prof_anet' && loadedFromWorkspace.serverUrl === 'https://a.hub.example');

  const missingWorkspaceProfile = await loadSessionForWindow('prof_signed_out', 'workspace-anet', {
    loadProfile: async () => { throw new Error('NoEntry'); },
    loadActive: async () => localCfg,
    sessionIdOf: c => c?.profileId,
  });
  ck('#102: 工作区窗绑定账号已登出/缺失时返回 null，绝不静默回退到本机工作区',
    missingWorkspaceProfile === null);

  const stubMatchingActive = await loadSessionForWindow('prof_anet', 'main', {
    loadProfile: async () => { throw new Error('stub lacks load_desktop_profile'); },
    loadActive: async () => anetCfg,
    sessionIdOf: c => c?.profileId,
  });
  ck('#102: 测试桩未实现 load_desktop_profile 且全局 active 恰好命中目标账号时平滑复用',
    stubMatchingActive?.profileId === 'prof_anet');

  const app = read('App.tsx');
  const winMod = read('src/desktop-settings-window.ts');
  const orgWin = read('src/OrgWorkspaceWindow.tsx');
  const caps = JSON.parse(read('src-tauri/capabilities/default.json')) as { windows: string[] };
  ck('主窗口的设置按钮打开独立窗口，没有桌面壳才留在主窗口', app.includes('void openSettingsWindow().then(opened => { if (!opened) setScreen({ name: \'settings\' }); })') && !app.includes("onPress={() => setScreen({ name: DESKTOP_SETTINGS_TAB.key })}"));
  ck('⌘, 也走独立窗口', app.includes("action.screen === 'settings'") && app.includes('void openSettingsWindow()'));
  ck('桌面「去设置语音」把分类交给新窗口', app.includes("void openSettingsWindow('voice')"));
  ck('设置窗只画设置页', app.includes('testID="dedicated-settings-window"') && app.includes('<SettingsScreen'));
  ck('能力表放行这个窗口', caps.windows.includes('settings'));
  ck('#6803 / #102: 主窗、多开工作区窗与独立设置窗按绑定关系监听 SETTINGS_SESSION_EVENT 并过滤来源与相等短路',
    app.includes('if (!syncsWithSettings) return;')
    && app.includes('if (!shouldApplySessionEvent(myWindowLabel, event.payload, boundOwner)) return;')
    && app.includes('if (sameSessionSnapshot(cfgRef.current, next))'));
  ck('#102: App 与独立组织窗均登记当前窗口账号上下文，并在冷启动/切号时走 loadSessionForWindow 与 shouldUseBorrowedProfileSwitch',
    app.includes('setCurrentWindowSettingsContext(')
    && app.includes('loadSessionForWindow(')
    && app.includes('shouldUseBorrowedProfileSwitch(')
    && orgWin.includes('setCurrentWindowSettingsContext('));
  ck('#6803 / #102: 复用已有设置窗唤醒时先派发带 ownerWindow/profileId 的 SETTINGS_SESSION_EVENT 再聚焦',
    winMod.includes('ownerWindow: resolved.ownerWindow')
    && winMod.includes('profileId: resolved.profileId')
    && winMod.indexOf('await emit(SETTINGS_SESSION_EVENT,') < winMod.indexOf('await existing.setFocus();'));
  ck('#129: 新建独立设置窗时传入当前主题 backgroundColor，避免建窗首帧闪底色',
    winMod.includes('backgroundColor: windowBackgroundFor(themeMode())'));

  console.log(`\ndesktop-settings-window: ${p}/${t} passed`);
  if (p !== t) process.exit(1);
}

void runAsyncChecks();
