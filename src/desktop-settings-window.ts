import { nativeTitleBarTheme, wireSettingsWindowTheme } from './native-title-bar-theme';
import { onThemePreferenceChange, setSystemColorScheme, themeMode, themePreference, type ThemeMode } from './theme';
import { windowBackgroundFor } from './window-background';
import { CUSTOM_TITLE_BAR_WINDOW_LABEL, currentWindowLabel, isWindowsTauriShell, settingsWindowDecorations, tauriShellPlatform } from './window-shell';
import { SETTINGS_CATEGORIES, requestSettingsDetail, rememberSettingsCategory, settingsDetailFromQuery, type SettingsCategoryKey, type SettingsDetailKey } from './settings-model';

export const MAIN_WINDOW_LABEL = CUSTOM_TITLE_BAR_WINDOW_LABEL;
export const SETTINGS_WINDOW_LABEL = 'settings';
export const SETTINGS_SESSION_EVENT = 'anet-session-changed';
export const SETTINGS_CATEGORY_EVENT = 'anet-settings-category';

export type SessionSyncSnapshot = {
  profileId?: string | null;
  serverUrl?: string | null;
  token?: string | null;
  networkId?: string | null;
} | null | undefined;

export type SettingsWindowContext = {
  profileId?: string | null;
  ownerWindow?: string | null;
};

export type SessionChangedPayload = {
  source?: string;
  targetWindow?: string | null;
  ownerWindow?: string | null;
  profileId?: string | null;
  explicitProfile?: boolean;
};

export type SettingsCategoryPayload = {
  category?: string;
  detail?: string;
  ownerWindow?: string | null;
  profileId?: string | null;
  explicitProfile?: boolean;
};

let currentWindowContext: { profileId: string | null; ownerWindow: string | null } = {
  profileId: null,
  ownerWindow: null,
};

/** 记录当前窗口（主窗 / 多开工作区窗 / 独立组织窗等）正在展示的账号与窗口标识，供打开或复用设置窗时绑定上下文。 */
export function setCurrentWindowSettingsContext(context: SettingsWindowContext | null): void {
  const owner = context?.ownerWindow?.trim();
  currentWindowContext = {
    profileId: context?.profileId?.trim() || null,
    ownerWindow: owner && owner !== SETTINGS_WINDOW_LABEL ? owner : null,
  };
}

export function getCurrentWindowSettingsContext(): { profileId: string | null; ownerWindow: string | null } {
  return { ...currentWindowContext };
}

export function resolveSettingsWindowContext(
  override?: SettingsWindowContext | null,
  detectedLabel: string | null = currentWindowLabel(),
): { profileId: string | null; ownerWindow: string } {
  const rawOwner = override?.ownerWindow?.trim() || currentWindowContext.ownerWindow || detectedLabel?.trim() || MAIN_WINDOW_LABEL;
  const ownerWindow = rawOwner === SETTINGS_WINDOW_LABEL ? MAIN_WINDOW_LABEL : rawOwner;
  const hasOverrideProfile = override !== undefined && override !== null && 'profileId' in override;
  const profileId = hasOverrideProfile
    ? (override.profileId?.trim() || null)
    : currentWindowContext.profileId;
  return { profileId, ownerWindow };
}

/** 两个会话快照指向同一账号、Hub、令牌与网络时短路，避免窗口间双向同步死循环。 */
export function sameSessionSnapshot(a: SessionSyncSnapshot, b: SessionSyncSnapshot): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (a.profileId ?? '') === (b.profileId ?? '')
    && (a.serverUrl ?? '') === (b.serverUrl ?? '')
    && (a.token ?? '') === (b.token ?? '')
    && (a.networkId ?? '') === (b.networkId ?? '');
}

/**
 * 判断某个窗口是否应响应一条会话变更事件：
 * 1) 过滤本窗口自发事件防自激；
 * 2) 显式指定 targetWindow 时仅目标窗口接收；
 * 3) 独立设置窗已绑定特定触发窗口（如多开工作区窗）时，仅接受该触发窗口的更新或显式 rebind（ownerWindow）；
 * 4) 非设置窗不接受其他工作区窗的无目标广播，避免多窗口间互相串号。
 */
export function shouldApplySessionEvent(
  currentLabel: string | null | undefined,
  payload: SessionChangedPayload | null | undefined,
  boundOwnerWindow?: string | null,
): boolean {
  const source = payload?.source?.trim();
  const current = currentLabel?.trim();
  if (source && current && source === current) return false;
  const target = payload?.targetWindow?.trim();
  if (target && current && target !== current) return false;
  if (current === SETTINGS_WINDOW_LABEL) {
    if (payload?.ownerWindow?.trim()) return true;
    const bound = boundOwnerWindow?.trim();
    if (bound && source && source !== bound) return false;
    return true;
  }
  if (!target && current) {
    if (current === MAIN_WINDOW_LABEL) {
      return !source || source === SETTINGS_WINDOW_LABEL;
    }
    return false;
  }
  return true;
}

/**
 * 切换账号时是否走「窗口借用（loadHubProfile）」而非改写磁盘全局 active_profile_id（switchHubProfile）：
 * - 多开工作区窗口始终借用，不动主窗口；
 * - 独立设置窗若当前绑定的是非主窗口（如多开工作区窗），切号只同步该触发窗口，同样借用不动主窗口；
 * - 主窗口及其绑定的设置窗走全局切换。
 */
export function shouldUseBorrowedProfileSwitch(opts: {
  isWorkspaceWindow: boolean;
  isSettingsWindow: boolean;
  settingsOwnerWindow?: string | null;
}): boolean {
  if (opts.isWorkspaceWindow) return true;
  if (opts.isSettingsWindow) {
    const owner = opts.settingsOwnerWindow?.trim();
    return Boolean(owner && owner !== MAIN_WINDOW_LABEL);
  }
  return false;
}

/**
 * 按窗口绑定的 profileId 加载会话：
 * - 优先精确按 profileId 读取（不依赖全局 active_profile_id）；
 * - 仅当 loadProfile 失败且磁盘全局 active 恰好就是目标 profileId（如测试桩未实现 load_desktop_profile）时复用；
 * - 绑定到非主窗口时绝不静默回退到无关的全局 active_profile_id（如本机工作区）。
 */
export async function loadSessionForWindow<Cfg>(
  profileId: string | null | undefined,
  ownerWindow: string | null | undefined,
  deps: {
    loadProfile: (profileId: string) => Promise<Cfg>;
    loadActive: () => Promise<Cfg | null>;
    sessionIdOf: (cfg: Cfg | null | undefined) => string | undefined;
  },
): Promise<Cfg | null> {
  const requested = profileId?.trim();
  if (!requested) return deps.loadActive();
  try {
    return await deps.loadProfile(requested);
  } catch {
    const active = await deps.loadActive().catch(() => null);
    if (active && deps.sessionIdOf(active) === requested) return active;
    const owner = ownerWindow?.trim();
    if (owner && owner !== MAIN_WINDOW_LABEL) return null;
    return active;
  }
}

const CATEGORY_KEYS = new Set(SETTINGS_CATEGORIES.map(category => category.key));

export function settingsCategoryFromQuery(value: string | null): SettingsCategoryKey | null {
  const category = value?.trim();
  return category && CATEGORY_KEYS.has(category as SettingsCategoryKey) ? category as SettingsCategoryKey : null;
}

export function settingsWindowUrl(
  category?: string | null,
  detail?: string | null,
  context?: SettingsWindowContext | null,
): string {
  const query = new URLSearchParams({ settings: '1' });
  const known = settingsCategoryFromQuery(category ?? null);
  if (known) query.set('category', known);
  // #653:直接打开某个三级页(弱密码横幅 → 修改密码)。
  const page = settingsDetailFromQuery(detail);
  if (page) query.set('detail', page);
  // Security: URL 仅承载路由标识（profileId / ownerWindow），绝不携带凭据或令牌。
  const profileId = context?.profileId?.trim();
  if (profileId) query.set('profile', profileId);
  const ownerWindow = context?.ownerWindow?.trim();
  if (ownerWindow && ownerWindow !== SETTINGS_WINDOW_LABEL) query.set('ownerWindow', ownerWindow);
  return `/?${query.toString()}`;
}

export function requestedSettingsWindow(search = typeof location === 'undefined' ? '' : location.search): boolean {
  return new URLSearchParams(search).get('settings') === '1';
}

export function requestedSettingsCategory(search = typeof location === 'undefined' ? '' : location.search): SettingsCategoryKey | null {
  if (!requestedSettingsWindow(search)) return null;
  return settingsCategoryFromQuery(new URLSearchParams(search).get('category'));
}

export function requestedSettingsDetail(search = typeof location === 'undefined' ? '' : location.search): SettingsDetailKey | null {
  if (!requestedSettingsWindow(search)) return null;
  return settingsDetailFromQuery(new URLSearchParams(search).get('detail'));
}

export function requestedSettingsProfileId(search = typeof location === 'undefined' ? '' : location.search): string | null {
  if (!requestedSettingsWindow(search)) return null;
  const profileId = new URLSearchParams(search).get('profile')?.trim();
  return profileId || null;
}

export function requestedSettingsOwnerWindow(search = typeof location === 'undefined' ? '' : location.search): string | null {
  if (!requestedSettingsWindow(search)) return null;
  const owner = new URLSearchParams(search).get('ownerWindow')?.trim();
  return owner && owner !== SETTINGS_WINDOW_LABEL ? owner : null;
}

/** #743:建窗时就带上标题栏 theme(Windows 才给),第一帧就不是白条。null/undefined = 跟系统。 */
export function settingsWindowTheme(windows = isWindowsTauriShell()): ThemeMode | undefined {
  return windows ? nativeTitleBarTheme(themePreference(), themeMode()) ?? undefined : undefined;
}

/** #743:设置窗里调用 —— 主题切换时原生标题栏实时跟着变(Windows);系统读数改从主窗取。返回取消订阅。 */
export function followThemeInSettingsTitleBar(): () => void {
  if (!isWindowsTauriShell()) return () => {};
  let stop = () => {};
  let cancelled = false;
  void Promise.all([import('@tauri-apps/api/webviewWindow'), import('@tauri-apps/api/window')]).then(async ([{ getCurrentWebviewWindow }, { Window }]) => {
    if (cancelled) return;
    const off = await wireSettingsWindowTheme({
      current: getCurrentWebviewWindow(),
      // 系统读数只认主窗(没被钉住);设置窗自己的 theme()/matchMedia 是钉住后的值。
      byLabel: label => Window.getByLabel(label),
      feedSystem: setSystemColorScheme,
      read: () => ({ pref: themePreference(), mode: themeMode() }),
      subscribe: onThemePreferenceChange,
    });
    if (cancelled) off(); else stop = off;
  }).catch(() => {});
  return () => { cancelled = true; stop(); };
}

const tauri = () => !!(globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;

/** Mac / Windows：设置单独开一个窗口。没有桌面壳时返回 false，调用方留在主窗口。 */
export async function openSettingsWindow(
  category?: string | null,
  detail?: SettingsDetailKey | null,
  context?: SettingsWindowContext | null,
): Promise<boolean> {
  if (!tauri()) return false;
  const known = settingsCategoryFromQuery(category ?? null);
  if (known) rememberSettingsCategory(known);
  if (detail) requestSettingsDetail(detail);
  const resolved = resolveSettingsWindowContext(context);
  const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
  const existing = await WebviewWindow.getByLabel(SETTINGS_WINDOW_LABEL);
  if (existing) {
    const { emit } = await import('@tauri-apps/api/event');
    // #6803 / #102: 复用已有设置窗时先定向同步触发窗口的 ownerWindow + profileId，再聚焦窗口，
    // 防止 focus 回调早于事件到达时重读旧账号或回退到本机工作区。
    await emit(SETTINGS_SESSION_EVENT, {
      source: resolved.ownerWindow,
      targetWindow: SETTINGS_WINDOW_LABEL,
      ownerWindow: resolved.ownerWindow,
      profileId: resolved.profileId,
      explicitProfile: resolved.profileId !== null,
    } satisfies SessionChangedPayload);
    if (known) {
      await emit(SETTINGS_CATEGORY_EVENT, {
        category: known,
        ...(detail ? { detail } : {}),
        ownerWindow: resolved.ownerWindow,
        profileId: resolved.profileId,
        explicitProfile: resolved.profileId !== null,
      } satisfies SettingsCategoryPayload);
    }
    await existing.show();
    await existing.setFocus();
    return true;
  }
  new WebviewWindow(SETTINGS_WINDOW_LABEL, {
    url: settingsWindowUrl(known, detail, resolved),
    title: '设置 · ANet',
    width: 960,
    height: 720,
    minWidth: 720,
    minHeight: 520,
    focus: true,
    theme: settingsWindowTheme(),
    backgroundColor: windowBackgroundFor(themeMode()),
    // 2026-11-25 admin Windows 截图「这个也挺难看的」：Windows 关掉原生白条标题栏，
    // 改由透明自绘 WinTitleBar 接管（融入整窗渐变），并显式开 shadow + resizable
    // 保留 Win11 圆角/阴影与无边框缩放；macOS 保持 decorations=true + overlay 红黄绿灯。
    decorations: settingsWindowDecorations(tauriShellPlatform()),
    shadow: true,
    resizable: true,
    titleBarStyle: 'overlay',
    hiddenTitle: true,
    dragDropEnabled: false,
  });
  return true;
}

export async function closeSettingsWindow(): Promise<void> {
  if (!tauri()) return;
  const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
  await getCurrentWebviewWindow().close();
}

/** 主窗口、多开工作区窗口或设置窗口改了账号/登录态/网络之后，定向通知对应窗口刷新会话。 */
export async function notifySessionChanged(input?: string | SessionChangedPayload): Promise<void> {
  if (!tauri()) return;
  const { emit } = await import('@tauri-apps/api/event');
  const payload: SessionChangedPayload = typeof input === 'string'
    ? { source: input }
    : { ...(input ?? {}) };
  if (!payload.source) {
    try {
      const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
      payload.source = getCurrentWebviewWindow().label;
    } catch {
      payload.source = requestedSettingsWindow() ? SETTINGS_WINDOW_LABEL : MAIN_WINDOW_LABEL;
    }
  }
  await emit(SETTINGS_SESSION_EVENT, payload);
}
