// Persistence & cross-window synchronization for:
//   1. Floating AI Assistant visibility toggle (Settings → Appearance, default OFF)
//   2. User self-configured model API settings (SecureStore on iOS/Android, harmonyKv on HarmonyOS, localStorage on Web/Desktop)
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as SecureStore from 'expo-secure-store';
import { harmonyKv, isHarmonyShell } from './harmony-bridge';
import {
  DEFAULT_AI_ASSISTANT_ENABLED,
  normalizeAssistantApiConfig,
  parseStoredAiAssistantEnabled,
  type AiAssistantApiConfig,
} from './ai-assistant-model';

export { DEFAULT_AI_ASSISTANT_ENABLED };

const ENABLED_KEY = 'anet.aiAssistant.enabled.v1';
const ENABLED_EVENT = 'anet-ai-assistant-enabled-changed';
const API_CONFIG_KEY = 'anet.aiAssistant.apiConfig.v1';
const API_CONFIG_EVENT = 'anet-ai-assistant-api-config-changed';

const isWeb = Platform.OS === 'web';
const enabledFilePath = () => FileSystem.documentDirectory + 'ai_assistant_enabled_v1.json';

const enabledListeners = new Set<() => void>();
const apiListeners = new Set<() => void>();

function readWebEnabled(): boolean {
  try {
    return parseStoredAiAssistantEnabled(globalThis.localStorage?.getItem(ENABLED_KEY));
  } catch { /* storage disabled */ }
  return DEFAULT_AI_ASSISTANT_ENABLED;
}

function parseStoredApiConfig(raw: string | null | undefined): AiAssistantApiConfig | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const checked = normalizeAssistantApiConfig(parsed);
    return checked.ok ? checked.config : null;
  } catch {
    return null;
  }
}

function readWebApiConfig(): AiAssistantApiConfig | null {
  try {
    return parseStoredApiConfig(globalThis.localStorage?.getItem(API_CONFIG_KEY));
  } catch {
    return null;
  }
}

let enabledState: boolean = isWeb && !isHarmonyShell() ? readWebEnabled() : DEFAULT_AI_ASSISTANT_ENABLED;
let apiConfigState: AiAssistantApiConfig | null = isWeb && !isHarmonyShell() ? readWebApiConfig() : null;
let loadedPromise: Promise<void> | undefined;
let writingEnabled = Promise.resolve();

function applyEnabled(next: boolean) {
  if (enabledState === next) return false;
  enabledState = next;
  enabledListeners.forEach(fn => fn());
  return true;
}

function applyApiConfig(next: AiAssistantApiConfig | null) {
  const prevKey = apiConfigState ? JSON.stringify(apiConfigState) : '';
  const nextKey = next ? JSON.stringify(next) : '';
  if (prevKey === nextKey) return false;
  apiConfigState = next;
  apiListeners.forEach(fn => fn());
  return true;
}

function refreshWebEnabled() {
  if (!isWeb || isHarmonyShell()) return;
  applyEnabled(readWebEnabled());
}

function refreshWebApiConfig() {
  if (!isWeb || isHarmonyShell()) return;
  applyApiConfig(readWebApiConfig());
}

function onEnabledStorage(e: StorageEvent) {
  if (e.key === null || e.key === ENABLED_KEY) refreshWebEnabled();
}

function onApiStorage(e: StorageEvent) {
  if (e.key === null || e.key === API_CONFIG_KEY) refreshWebApiConfig();
}

export const getAiAssistantEnabled = () => enabledState;

export function subscribeAiAssistantEnabled(listener: () => void) {
  if (isWeb && !isHarmonyShell() && enabledListeners.size === 0) {
    globalThis.addEventListener('storage', onEnabledStorage);
    globalThis.addEventListener(ENABLED_EVENT, refreshWebEnabled);
    refreshWebEnabled();
  }
  enabledListeners.add(listener);
  return () => {
    enabledListeners.delete(listener);
    if (isWeb && !isHarmonyShell() && enabledListeners.size === 0) {
      globalThis.removeEventListener('storage', onEnabledStorage);
      globalThis.removeEventListener(ENABLED_EVENT, refreshWebEnabled);
    }
  };
}

export const useAiAssistantEnabled = () =>
  useSyncExternalStore(subscribeAiAssistantEnabled, getAiAssistantEnabled, getAiAssistantEnabled);

export const getAiAssistantApiConfig = () => apiConfigState;

export function subscribeAiAssistantApiConfig(listener: () => void) {
  if (isWeb && !isHarmonyShell() && apiListeners.size === 0) {
    globalThis.addEventListener('storage', onApiStorage);
    globalThis.addEventListener(API_CONFIG_EVENT, refreshWebApiConfig);
    refreshWebApiConfig();
  }
  apiListeners.add(listener);
  return () => {
    apiListeners.delete(listener);
    if (isWeb && !isHarmonyShell() && apiListeners.size === 0) {
      globalThis.removeEventListener('storage', onApiStorage);
      globalThis.removeEventListener(API_CONFIG_EVENT, refreshWebApiConfig);
    }
  };
}

export const useAiAssistantApiConfig = () =>
  useSyncExternalStore(subscribeAiAssistantApiConfig, getAiAssistantApiConfig, getAiAssistantApiConfig);

export function loadAiAssistantPrefs(): Promise<void> {
  if (isWeb && !isHarmonyShell()) {
    refreshWebEnabled();
    refreshWebApiConfig();
    return Promise.resolve();
  }
  return loadedPromise ??= (async () => {
    const beforeEnabled = enabledState;
    const beforeApi = apiConfigState;
    try {
      if (isWeb && isHarmonyShell()) {
        const rawEnabled = await harmonyKv.get(ENABLED_KEY);
        if (enabledState === beforeEnabled && (rawEnabled === 'true' || rawEnabled === 'false')) {
          applyEnabled(rawEnabled === 'true');
        }
        const rawApi = await harmonyKv.get(API_CONFIG_KEY);
        if (apiConfigState === beforeApi) applyApiConfig(parseStoredApiConfig(rawApi));
        return;
      }
      if (FileSystem.documentDirectory) {
        try {
          const parsed = JSON.parse(await FileSystem.readAsStringAsync(enabledFilePath()));
          if (enabledState === beforeEnabled && typeof parsed?.enabled === 'boolean') {
            applyEnabled(parsed.enabled);
          }
        } catch { /* missing or corrupt -> default false */ }
      }
      try {
        const rawApi = await SecureStore.getItemAsync(API_CONFIG_KEY);
        if (apiConfigState === beforeApi) applyApiConfig(parseStoredApiConfig(rawApi));
      } catch { /* unavailable -> keep null */ }
    } catch { /* ignore storage errors */ }
  })();
}

export async function setAiAssistantEnabled(next: boolean): Promise<void> {
  const changed = applyEnabled(next);
  if (isWeb && isHarmonyShell()) {
    await harmonyKv.set(ENABLED_KEY, String(next)).catch(() => {});
    return;
  }
  if (isWeb) {
    try { globalThis.localStorage?.setItem(ENABLED_KEY, String(next)); } catch { /* ignore */ }
    if (changed) globalThis.dispatchEvent(new Event(ENABLED_EVENT));
    return;
  }
  if (FileSystem.documentDirectory) {
    writingEnabled = writingEnabled
      .then(() => FileSystem.writeAsStringAsync(enabledFilePath(), JSON.stringify({ enabled: next })))
      .catch(() => {});
    await writingEnabled;
  }
}

export async function saveAiAssistantApiConfig(raw: AiAssistantApiConfig): Promise<AiAssistantApiConfig> {
  const checked = normalizeAssistantApiConfig(raw);
  if (!checked.ok) throw new Error(checked.error);
  const next = checked.config;
  const serialized = JSON.stringify(next);
  const changed = applyApiConfig(next);
  if (isWeb && isHarmonyShell()) {
    await harmonyKv.set(API_CONFIG_KEY, serialized).catch(() => {});
    return next;
  }
  if (isWeb) {
    try { globalThis.localStorage?.setItem(API_CONFIG_KEY, serialized); } catch { /* ignore */ }
    if (changed) globalThis.dispatchEvent(new Event(API_CONFIG_EVENT));
    return next;
  }
  await SecureStore.setItemAsync(API_CONFIG_KEY, serialized).catch(() => {});
  return next;
}

export async function clearAiAssistantApiConfig(): Promise<void> {
  const changed = applyApiConfig(null);
  if (isWeb && isHarmonyShell()) {
    await harmonyKv.del(API_CONFIG_KEY).catch(() => {});
    return;
  }
  if (isWeb) {
    try { globalThis.localStorage?.removeItem(API_CONFIG_KEY); } catch { /* ignore */ }
    if (changed) globalThis.dispatchEvent(new Event(API_CONFIG_EVENT));
    return;
  }
  await SecureStore.deleteItemAsync(API_CONFIG_KEY).catch(() => {});
}
