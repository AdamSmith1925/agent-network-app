// 桌面端可拖动调整宽度的第二栏规格与纯计算逻辑（零 RN 依赖，可直接单测）。
// 「任务」页继续保留独立的 task-sidebar-prefs.ts（anet.taskSidebar.width），
// 本模块覆盖其余 5 个带第二栏的桌面标签页：Agent、协作动态、服务器、定时任务、组织。

export type ResizableSidebarId = 'agents' | 'messages' | 'server' | 'scheduled' | 'org';

export interface SidebarResizeSpec {
  readonly id: ResizableSidebarId;
  readonly storageKey: string;
  readonly testID: string;
  readonly navLabelKey: string;
  readonly min: number;
  readonly max: number;
  readonly minMain: number;
}

export const SIDEBAR_RESIZE_SPECS: Readonly<Record<ResizableSidebarId, SidebarResizeSpec>> = {
  agents: {
    id: 'agents',
    storageKey: 'anet.sidebar.agents.width',
    testID: 'agents-sidebar-resize',
    navLabelKey: 'nav.agents',
    min: 200,
    max: 480,
    minMain: 420,
  },
  messages: {
    id: 'messages',
    storageKey: 'anet.sidebar.messages.width',
    testID: 'messages-sidebar-resize',
    navLabelKey: 'nav.messages',
    min: 200,
    max: 480,
    minMain: 420,
  },
  server: {
    id: 'server',
    storageKey: 'anet.sidebar.server.width',
    testID: 'server-sidebar-resize',
    navLabelKey: 'nav.server',
    min: 180,
    max: 420,
    minMain: 460,
  },
  scheduled: {
    id: 'scheduled',
    storageKey: 'anet.sidebar.scheduled.width',
    testID: 'scheduled-sidebar-resize',
    navLabelKey: 'nav.scheduled',
    min: 240,
    max: 560,
    minMain: 360,
  },
  org: {
    id: 'org',
    storageKey: 'anet.sidebar.org.width',
    testID: 'org-sidebar-resize',
    navLabelKey: 'nav.org',
    min: 180,
    max: 440,
    minMain: 420,
  },
};

export const RESIZABLE_SIDEBAR_IDS: readonly ResizableSidebarId[] = [
  'agents',
  'messages',
  'server',
  'scheduled',
  'org',
];

/** 桌面主壳内共享第二栏容器对应的页面标识（切换 Agent / 协作动态 / 服务器 时各自记忆宽度）。 */
export function workspaceSidebarIdFor(opts: {
  serverWorkspace: boolean;
  screenName: string;
}): ResizableSidebarId {
  if (opts.serverWorkspace) return 'server';
  if (opts.screenName === 'messages') return 'messages';
  return 'agents';
}

/** 根据当前可用宽度计算允许的最大侧栏宽度，保证右侧主窗口至少保留 minMain。 */
export function sidebarMaxWidth(id: ResizableSidebarId, available: number): number {
  const spec = SIDEBAR_RESIZE_SPECS[id];
  const safeAvailable = Number.isFinite(available) ? Math.floor(available) : spec.max + spec.minMain;
  return Math.max(spec.min, Math.min(spec.max, safeAvailable - spec.minMain));
}

/** 将目标宽度夹紧到 [spec.min, max] 整数像素。 */
export function clampSidebarWidth(id: ResizableSidebarId, width: number, max: number): number {
  const spec = SIDEBAR_RESIZE_SPECS[id];
  const safeWidth = Number.isFinite(width) ? Math.round(width) : spec.min;
  return Math.min(max, Math.max(spec.min, safeWidth));
}

export function readSidebarWidth(id: ResizableSidebarId): number | null {
  const spec = SIDEBAR_RESIZE_SPECS[id];
  try {
    const raw = (globalThis as { localStorage?: Storage }).localStorage?.getItem(spec.storageKey);
    if (raw === null || raw === undefined || raw === '') return null;
    const width = Number(raw);
    if (Number.isInteger(width) && width >= spec.min && width <= spec.max) return width;
  } catch {
    /* storage may be disabled */
  }
  return null;
}

export function writeSidebarWidth(id: ResizableSidebarId, width: number | null): void {
  const spec = SIDEBAR_RESIZE_SPECS[id];
  try {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    if (!storage) return;
    if (width === null) {
      storage.removeItem(spec.storageKey);
      return;
    }
    const rounded = Math.round(width);
    if (rounded >= spec.min && rounded <= spec.max) {
      storage.setItem(spec.storageKey, String(rounded));
    }
  } catch {
    /* keep the in-memory width */
  }
}
