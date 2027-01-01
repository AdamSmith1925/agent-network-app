// #79 — exercise HubFederationEntry placements ("features" and "settings") real onPress,
// scoped admin grant, bilingual labels, and modal lifecycle. No device or network needed.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { act, createElement, useLayoutEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { setLanguagePreference } from './i18n';

const noop = () => null;
const doc = { addEventListener: noop };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, window: { document: doc, HTMLIFrameElement: class {} } });
const root = createRoot({ nodeType: 1, tagName: 'DIV', ownerDocument: doc, addEventListener: noop } as unknown as Element);

type Control = { testID: string; label?: string; value?: string; onPress?: () => void; onClose?: () => void };
const controls = new Map<string, Control>();
function capture(props: Control) {
  useLayoutEffect(() => {
    controls.set(props.testID, props);
    return () => { controls.delete(props.testID); };
  });
  return null;
}
function passthrough({ children }: { children?: ReactNode }) {
  return children ?? null;
}

mock.module('react-native', () => ({
  Platform: { OS: 'ios' },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
  Keyboard: { dismiss: noop },
  ActivityIndicator: noop,
  Pressable: noop,
  View: noop,
}));
mock.module('expo-clipboard', () => ({ setStringAsync: async () => {} }));
mock.module('./settings-kit', () => ({ SettingsRow: capture, SettingsGroup: passthrough }));
mock.module('./DialogFrame', () => ({ default: capture }));
mock.module('./ui-text', () => ({ Text: noop, TextInput: noop }));
mock.module('./icons', () => ({ Ionicons: noop }));
mock.module('./storage', () => ({
  federationPairingKv: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  listHubProfiles: async () => ({ profiles: [] }),
}));
mock.module('./app-fetch', () => ({
  appFetch: async () => ({ status: 503, json: async () => ({ ok: false, error: 'federation_disabled' }) }),
  appFetchLoad: async () => ({ status: 503, json: async () => ({ ok: false, error: 'federation_disabled' }) }),
}));

const { HubFederationEntry } = await import('./HubFederationCard');

const cfg = { serverUrl: 'https://example.invalid', networkId: 'net_1', username: 'me', token: 'test' };
const adminMe = { user: { user_id: 'u_1', username: 'me', role: 'admin' }, networks: [{ network_id: 'net_1', member_role: 'member' }] };
const memberMe = { user: { user_id: 'u_2', username: 'mem', role: 'user' }, networks: [{ network_id: 'net_1', member_role: 'member' }] };

const featuresRow = () => controls.get('features-hub-federation-entry');
const settingsRow = () => controls.get('settings-hub-federation-entry');
const modal = () => controls.get('hub-federation-modal');

// 1. Unverified or non-admin renders nothing
await act(async () => { root.render(createElement(HubFederationEntry, { cfg, placement: 'features', authMe: null })); });
assert.equal(controls.size, 0, 'unverified session hides entry');
await act(async () => { root.render(createElement(HubFederationEntry, { cfg, placement: 'features', authMe: memberMe })); });
assert.equal(controls.size, 0, 'non-admin member hides entry');

// 2. Admin sees bilingual phone features row, opens & closes federation modal
await act(async () => { root.render(createElement(HubFederationEntry, { cfg, placement: 'features', authMe: adminMe })); });
for (const [language, label] of [['zh', '跨 Hub 联邦'], ['en', 'Cross-Hub Federation']] as const) {
  await act(async () => { setLanguagePreference(language); });
  assert.equal(featuresRow()?.label, label);
  assert.equal(modal(), undefined);
  await act(async () => { featuresRow()!.onPress!(); });
  assert.ok(modal(), 'one press opens the federation modal');
  await act(async () => { modal()!.onClose!(); });
  assert.equal(modal(), undefined);
}

// 3. Revocation removes row and open modal, and re-granting does not reopen stale modal
await act(async () => { featuresRow()!.onPress!(); });
assert.ok(modal());
await act(async () => { root.render(createElement(HubFederationEntry, { cfg, placement: 'features', authMe: memberMe })); });
assert.equal(controls.size, 0, 'revocation removes the row and its open modal');
await act(async () => { root.render(createElement(HubFederationEntry, { cfg, placement: 'features', authMe: adminMe })); });
assert.ok(featuresRow() && !modal(), 'a later grant cannot reopen the previous modal');

// 4. Desktop/account settings placement shows SettingsRow inside SettingsGroup with Server value
await act(async () => { setLanguagePreference('zh'); });
await act(async () => { root.render(createElement(HubFederationEntry, { cfg, placement: 'settings', authMe: adminMe })); });
assert.equal(settingsRow()?.label, '跨 Hub 联邦');
assert.equal(settingsRow()?.value, '服务器');
await act(async () => { settingsRow()!.onPress!(); });
assert.ok(modal(), 'settings placement opens the federation modal');
await act(async () => { modal()!.onClose!(); });
assert.equal(modal(), undefined);

await act(async () => { root.unmount(); });
console.log('1/1 passed');
