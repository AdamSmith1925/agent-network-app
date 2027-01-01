import { readFileSync } from 'node:fs';
import {
  clampSidebarWidth,
  readSidebarWidth,
  RESIZABLE_SIDEBAR_IDS,
  SIDEBAR_RESIZE_SPECS,
  sidebarMaxWidth,
  workspaceSidebarIdFor,
  writeSidebarWidth,
  type ResizableSidebarId,
} from './desktop-sidebar-resize';
import { setLanguagePreference, t as translate } from './i18n';

let passed = 0;
let total = 0;
const ck = (name: string, ok: boolean) => {
  total++;
  if (ok) passed++;
  console.log(`${ok ? '✓' : '✗'} ${name}`);
};

const installStorage = (map: Map<string, string> | null, fail = false) => {
  if (map === null) {
    (globalThis as { localStorage?: Storage }).localStorage = undefined;
    return;
  }
  (globalThis as { localStorage?: Partial<Storage> }).localStorage = {
    getItem: (key: string) => {
      if (fail) throw new Error('storage denied');
      return map.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (fail) throw new Error('storage denied');
      map.set(key, value);
    },
    removeItem: (key: string) => {
      if (fail) throw new Error('storage denied');
      map.delete(key);
    },
  } as Storage;
};

ck('all 5 requested pages have distinct storage keys, testIDs, and valid min < max bounds', (() => {
  const keys = new Set(RESIZABLE_SIDEBAR_IDS.map(id => SIDEBAR_RESIZE_SPECS[id].storageKey));
  const testIds = new Set(RESIZABLE_SIDEBAR_IDS.map(id => SIDEBAR_RESIZE_SPECS[id].testID));
  return RESIZABLE_SIDEBAR_IDS.length === 5
    && keys.size === 5
    && testIds.size === 5
    && RESIZABLE_SIDEBAR_IDS.every(id => {
      const s = SIDEBAR_RESIZE_SPECS[id];
      return s.min > 0 && s.max > s.min && s.minMain >= 360;
    });
})());

ck('sidebarMaxWidth protects main pane on narrow desktop (860px / 720px) and caps at spec.max on wide screens',
  sidebarMaxWidth('agents', 796) === 376
  && sidebarMaxWidth('messages', 796) === 376
  && sidebarMaxWidth('server', 796) === 336
  && sidebarMaxWidth('scheduled', 720) === 360
  && sidebarMaxWidth('org', 796) === 376
  && sidebarMaxWidth('agents', 1600) === 480
  && sidebarMaxWidth('scheduled', 1600) === 560
  && sidebarMaxWidth('org', 1600) === 440
  && sidebarMaxWidth('server', 500) === SIDEBAR_RESIZE_SPECS.server.min);

ck('clampSidebarWidth clamps and rounds to [min, max]',
  clampSidebarWidth('agents', 120, 376) === 200
  && clampSidebarWidth('agents', 500, 376) === 376
  && clampSidebarWidth('agents', 260.4, 376) === 260
  && clampSidebarWidth('scheduled', 100, 400) === 240
  && clampSidebarWidth('org', 300.6, 440) === 301);

ck('workspaceSidebarIdFor routes agents, messages (activity), and server independently',
  workspaceSidebarIdFor({ serverWorkspace: false, screenName: 'agents' }) === 'agents'
  && workspaceSidebarIdFor({ serverWorkspace: false, screenName: 'chat' }) === 'agents'
  && workspaceSidebarIdFor({ serverWorkspace: false, screenName: 'dm' }) === 'agents'
  && workspaceSidebarIdFor({ serverWorkspace: false, screenName: 'messages' }) === 'messages'
  && workspaceSidebarIdFor({ serverWorkspace: true, screenName: 'server' }) === 'server'
  && workspaceSidebarIdFor({ serverWorkspace: true, screenName: 'hubProviders' }) === 'server');

ck('per-tab persistence isolates widths across all 5 sidebars, ignores invalid values, and resets on null', (() => {
  const map = new Map<string, string>();
  installStorage(map);
  writeSidebarWidth('agents', 260);
  writeSidebarWidth('messages', 220);
  writeSidebarWidth('server', 200);
  writeSidebarWidth('scheduled', 410);
  writeSidebarWidth('org', 320);

  const readsOk = readSidebarWidth('agents') === 260
    && readSidebarWidth('messages') === 220
    && readSidebarWidth('server') === 200
    && readSidebarWidth('scheduled') === 410
    && readSidebarWidth('org') === 320;

  writeSidebarWidth('messages', null);
  map.set(SIDEBAR_RESIZE_SPECS.agents.storageKey, '9999');
  map.set(SIDEBAR_RESIZE_SPECS.org.storageKey, 'abc');
  map.set(SIDEBAR_RESIZE_SPECS.server.storageKey, '210.5');

  return readsOk
    && readSidebarWidth('messages') === null
    && readSidebarWidth('agents') === null
    && readSidebarWidth('org') === null
    && readSidebarWidth('server') === null
    && readSidebarWidth('scheduled') === 410;
})());

ck('storage unavailable or throwing degrades gracefully without throwing', (() => {
  installStorage(null);
  let threw = false;
  try {
    writeSidebarWidth('agents', 260);
    if (readSidebarWidth('agents') !== null) return false;
  } catch { threw = true; }

  installStorage(new Map(), true);
  try {
    writeSidebarWidth('org', 260);
    if (readSidebarWidth('org') !== null) return false;
  } catch { threw = true; }
  return !threw;
})());

ck('i18n sidebar.resizeNamed renders cleanly in zh and en for all 5 pages', (() => {
  const checkLang = (lang: 'zh' | 'en') => {
    setLanguagePreference(lang);
    return RESIZABLE_SIDEBAR_IDS.every((id: ResizableSidebarId) => {
      const label = translate('sidebar.resizeNamed', { name: translate(SIDEBAR_RESIZE_SPECS[id].navLabelKey) });
      return label.length > 0 && !label.includes('{name}') && (lang === 'en' ? !/[\u4e00-\u9fff]/.test(label) : true);
    });
  };
  const ok = checkLang('zh') && checkLang('en');
  setLanguagePreference('zh');
  return ok;
})());

const appSrc = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
const scheduledSrc = readFileSync(new URL('./ScheduledTasksScreen.tsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
const orgSrc = readFileSync(new URL('./AgentOrgScreen.tsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
const hookSrc = readFileSync(new URL('./useResizableSidebar.tsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n');

ck('App.tsx wires useResizableSidebar for Agent, Activity, and Server while preserving Tasks and Studio',
  appSrc.includes('workspaceSidebarIdFor({ serverWorkspace, screenName: screen.name })')
  && appSrc.includes('style={[desktopStyles.conversations, workspaceSidebar.style]}')
  && appSrc.includes('{workspaceSidebar.handle}')
  && appSrc.includes('<DesktopTaskSidebar')
  && appSrc.includes('{studioWorkspace ? null : taskWorkspace ? ('));

ck('ScheduledTasksScreen.tsx wires useResizableSidebar for wide master-detail left column',
  scheduledSrc.includes("id: 'scheduled'")
  && scheduledSrc.includes("testID={wide ? 'schedule-master-list' : undefined}")
  && scheduledSrc.includes('scheduleSidebar.style')
  && scheduledSrc.includes('{wide ? scheduleSidebar.handle : null}'));

ck('AgentOrgScreen.tsx wires useResizableSidebar for desktop org navigation column',
  orgSrc.includes("id: 'org'")
  && orgSrc.includes('orgSidebar.style')
  && orgSrc.includes('{!p.phone ? orgSidebar.handle : null}'));

ck('useResizableSidebar gates HTML separator handle on web only (native safe) with full a11y + keyboard + id-scoped preview',
  hookSrc.includes("enabled && Platform.OS === 'web'")
  && hookSrc.includes('preview?.id === id ? preview.width : null')
  && hookSrc.includes('role="separator"')
  && hookSrc.includes('aria-orientation="vertical"')
  && hookSrc.includes("e.key === 'ArrowLeft'")
  && hookSrc.includes("e.key === 'ArrowRight'")
  && hookSrc.includes("e.key === 'Escape'")
  && hookSrc.includes('onDoubleClick={() => commit(null)}'));

console.log(`${passed}/${total} passed`);
process.exit(passed === total ? 0 : 1);
