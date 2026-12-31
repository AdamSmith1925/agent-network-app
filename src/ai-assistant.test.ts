// @ts-nocheck -- repository test scripts run directly under Bun.
// #13 / #29: In-app floating AI Assistant (self-configured API, offline ANet guide, client config actions,
// Settings → Appearance default-OFF toggle, and cross-platform background-hide lifecycle).
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AI_ASSISTANT_PRESETS,
  ASSISTANT_MAX_HISTORY,
  ASSISTANT_ORB_SIZE,
  DEFAULT_AI_ASSISTANT_ENABLED,
  assistantActionLabelKey,
  assistantActionRequiresSignIn,
  assistantPanelRect,
  buildAssistantChatRequest,
  defaultAssistantOrbPosition,
  isAssistantApiConfigured,
  matchLocalAssistantResponse,
  normalizeAssistantApiConfig,
  parseAssistantReply,
  parseStoredAiAssistantEnabled,
  validateAssistantAction,
  type AssistantContextInfo,
} from './ai-assistant-model';
import { aiAssistantTranslations } from './i18n-ai-assistant';
import { filterSettings, visibleRowKeys } from './settings-model';
import { settingsText } from './i18n-settings';
import { setLanguagePreference, t } from './i18n';

const readNorm = (relPath: string) =>
  readFileSync(join(import.meta.dir, relPath), 'utf8').replace(/\r\n/g, '\n');

const sampleCtx: AssistantContextInfo = {
  signedIn: true,
  platform: 'desktop',
  theme: 'dark',
  language: 'zh',
  currentScreen: 'agents',
};

// 1. API config normalization & validation
{
  const okOpenAi = normalizeAssistantApiConfig({
    protocol: 'openai-chat-completions',
    baseUrl: ' https://api.openai.com/v1/// ',
    model: ' gpt-4o-mini ',
    apiKey: 'Bearer sk-test-1234567890',
  });
  assert.equal(okOpenAi.ok, true);
  if (okOpenAi.ok) {
    assert.equal(okOpenAi.config.baseUrl, 'https://api.openai.com/v1');
    assert.equal(okOpenAi.config.model, 'gpt-4o-mini');
    assert.equal(okOpenAi.config.apiKey, 'sk-test-1234567890');
    assert.equal(isAssistantApiConfigured(okOpenAi.config), true);
  }

  // Local loopback (e.g., Ollama) allows http + empty API key
  const okLocal = normalizeAssistantApiConfig({
    protocol: 'openai-chat-completions',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5',
    apiKey: '',
  });
  assert.equal(okLocal.ok, true);

  // Remote HTTP rejected
  const badHttp = normalizeAssistantApiConfig({
    protocol: 'openai-chat-completions',
    baseUrl: 'http://example.com/v1',
    model: 'gpt-4o-mini',
    apiKey: 'sk-test-1234567890',
  });
  assert.deepEqual(badHttp, { ok: false, error: 'url' });

  // Remote HTTPS without key rejected
  const missingKey = normalizeAssistantApiConfig({
    protocol: 'openai-chat-completions',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    apiKey: '   ',
  });
  assert.deepEqual(missingKey, { ok: false, error: 'key' });

  // Missing model rejected
  const missingModel = normalizeAssistantApiConfig({
    protocol: 'openai-chat-completions',
    baseUrl: 'https://api.openai.com/v1',
    model: ' ',
    apiKey: 'sk-test-1234567890',
  });
  assert.deepEqual(missingModel, { ok: false, error: 'model' });

  assert.ok(AI_ASSISTANT_PRESETS.length >= 4);
}

// 2. Multi-protocol request builder (OpenAI Chat, OpenAI Responses, Anthropic Messages)
{
  const longHistory = Array.from({ length: 20 }, (_, i) => ({
    role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    text: i === 19 ? 'leaked sk-secretkey99999999' : `turn-${i}`,
  }));

  const chatReq = buildAssistantChatRequest(
    { protocol: 'openai-chat-completions', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-secretkey99999999' },
    longHistory,
    '怎么切深色模式？',
    'zh',
    sampleCtx,
  );
  assert.equal(chatReq.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(chatReq.headers.Authorization, 'Bearer sk-secretkey99999999');
  const chatBody = JSON.parse(chatReq.body);
  assert.equal(chatBody.messages[0].role, 'system');
  // system + <= ASSISTANT_MAX_HISTORY turns + current user turn; credential-bearing history filtered out
  assert.ok(chatBody.messages.length <= ASSISTANT_MAX_HISTORY + 2);
  assert.ok(!chatReq.body.includes('sk-secretkey99999999'));

  const respReq = buildAssistantChatRequest(
    { protocol: 'openai-responses', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', apiKey: 'sk-resp-1234567890' },
    [],
    'How to add a node?',
    'en',
    { ...sampleCtx, language: 'en' },
  );
  assert.equal(respReq.url, 'https://api.openai.com/v1/responses');
  const respBody = JSON.parse(respReq.body);
  assert.equal(respBody.store, false);
  assert.ok(typeof respBody.instructions === 'string' && respBody.instructions.includes('ANet'));

  const anthReq = buildAssistantChatRequest(
    { protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-5', apiKey: 'sk-ant-1234567890' },
    [],
    'Hello',
    'en',
    sampleCtx,
  );
  assert.equal(anthReq.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(anthReq.headers['x-api-key'], 'sk-ant-1234567890');
  assert.equal(anthReq.headers['anthropic-version'], '2023-06-01');
}

// 3. Structured action parsing & strict allowlist validation
{
  const raw = [
    '好的，点击下面按钮即可切换主题并打开外观设置：',
    '```anet-action',
    '[{"kind":"set_theme","mode":"dark"},{"kind":"set_theme","mode":"dark"},{"kind":"navigate","target":"settings_appearance"},{"kind":"hack_shell","cmd":"rm -rf /"}]',
    '```',
    '```anet-action',
    '{bad json',
    '```',
  ].join('\n');
  const parsed = parseAssistantReply(raw);
  assert.equal(parsed.text, '好的，点击下面按钮即可切换主题并打开外观设置：');
  assert.deepEqual(parsed.actions, [
    { kind: 'set_theme', mode: 'dark' },
    { kind: 'navigate', target: 'settings_appearance' },
  ]);

  assert.equal(validateAssistantAction({ kind: 'set_theme', mode: 'neon' }), null);
  assert.equal(validateAssistantAction({ kind: 'set_font_scale', font: 'large' })?.kind, 'set_font_scale');
  assert.equal(validateAssistantAction({ kind: 'set_density', density: 'compact' })?.kind, 'set_density');
  assert.equal(validateAssistantAction({ kind: 'set_assistant_visible', enabled: false })?.kind, 'set_assistant_visible');
  assert.equal(assistantActionLabelKey({ kind: 'set_theme', mode: 'dark' }), 'aiAssistant.action.theme.dark');
  assert.equal(assistantActionRequiresSignIn({ kind: 'set_theme', mode: 'dark' }), false);
  assert.equal(assistantActionRequiresSignIn({ kind: 'navigate', target: 'org' }), true);
}

// 4. Built-in 0-node local guide & config intent matching
{
  const dark = matchLocalAssistantResponse('帮我切换到深色主题', 'zh', false);
  assert.equal(dark.matched, true);
  assert.deepEqual(dark.actions, [{ kind: 'set_theme', mode: 'dark' }]);

  const enLang = matchLocalAssistantResponse('Switch language to English', 'en', false);
  assert.equal(enLang.matched, true);
  assert.deepEqual(enLang.actions, [{ kind: 'set_language', lang: 'en' }]);

  const hide = matchLocalAssistantResponse('关闭悬浮窗', 'zh', false);
  assert.equal(hide.matched, true);
  assert.equal(hide.actions[0].kind, 'set_assistant_visible');
  assert.equal((hide.actions[0] as any).enabled, false);

  const createNode = matchLocalAssistantResponse('怎么快速创建第一个节点？', 'zh', false);
  assert.equal(createNode.matched, true);
  assert.ok(createNode.actions.some(a => a.kind === 'navigate' && a.target === 'quick_create'));

  const unknownNoApi = matchLocalAssistantResponse('今天天气怎么样', 'zh', false);
  assert.equal(unknownNoApi.matched, false);
  assert.ok(unknownNoApi.text.includes('API'));
}

// 5. Orb & panel geometry across desktop and mobile
{
  const desktopBounds = { width: 1280, height: 800, topInset: 28, bottomInset: 0, leftInset: 0, rightInset: 0 };
  const orb = defaultAssistantOrbPosition(desktopBounds);
  assert.equal(orb.side, 'right');
  assert.ok(orb.x >= desktopBounds.width - ASSISTANT_ORB_SIZE - 20);
  const desktopPanel = assistantPanelRect(desktopBounds, orb);
  assert.equal(desktopPanel.compact, false);
  assert.ok(desktopPanel.left >= 12 && desktopPanel.left + desktopPanel.width <= desktopBounds.width - 12);
  assert.ok(desktopPanel.top >= 28 + 12 && desktopPanel.top + desktopPanel.height <= desktopBounds.height - 12);

  const mobileBounds = { width: 390, height: 844, topInset: 47, bottomInset: 34, leftInset: 0, rightInset: 0 };
  const mobileOrb = defaultAssistantOrbPosition(mobileBounds);
  const mobilePanel = assistantPanelRect(mobileBounds, mobileOrb);
  assert.equal(mobilePanel.compact, true);
  assert.ok(mobilePanel.width <= mobileBounds.width - 24);
  assert.ok(mobilePanel.top >= mobileBounds.topInset + 12);
  assert.ok(mobilePanel.top + mobilePanel.height <= mobileBounds.height - mobileBounds.bottomInset - 12);
}

// 6. Settings → Appearance registration, bilingual i18n parity, and App/component wiring
{
  for (const q of ['AI 助手悬浮窗', '悬浮窗', 'AI', 'assistant', 'floating']) {
    const keys = visibleRowKeys(q, filterSettings(q, {}));
    assert.equal(keys?.has('appearance.aiAssistant'), true, `Settings search must find appearance.aiAssistant for "${q}"`);
  }
  setLanguagePreference('zh');
  assert.equal(settingsText('AI 助手悬浮窗'), 'AI 助手悬浮窗');
  setLanguagePreference('en');
  assert.equal(settingsText('AI 助手悬浮窗'), 'AI Assistant floating window');
  assert.equal(t('aiAssistant.title'), 'ANet AI Assistant');
  setLanguagePreference('system');

  const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
  for (const [k, pair] of Object.entries(aiAssistantTranslations)) {
    assert.ok(pair[0] && pair[1], `Missing zh/en copy for ${k}`);
    assert.equal(ph(pair[0]), ph(pair[1]), `Mismatched placeholders for ${k}`);
    assert.ok(!/[\u4e00-\u9fff]/.test(pair[1]), `English copy for ${k} must not contain Chinese characters`);
  }

  const prefsSrc = readNorm('ai-assistant-prefs.ts');
  const floatingSrc = readNorm('FloatingAiAssistant.tsx');
  const settingSrc = readNorm('AiAssistantSetting.tsx');
  const settingsScreenSrc = readNorm('SettingsScreen.tsx');
  const phonePagesSrc = readNorm('SettingsPhonePages.tsx');
  const appSrc = readNorm('../App.tsx');

  assert.equal(DEFAULT_AI_ASSISTANT_ENABLED, false, 'AI Assistant floating window defaults to OFF');
  assert.equal(parseStoredAiAssistantEnabled(null), false);
  assert.equal(parseStoredAiAssistantEnabled(undefined), false);
  assert.equal(parseStoredAiAssistantEnabled(''), false);
  assert.equal(parseStoredAiAssistantEnabled('unexpected'), false);
  assert.equal(parseStoredAiAssistantEnabled('true'), true);
  assert.equal(parseStoredAiAssistantEnabled(true), true);
  assert.equal(parseStoredAiAssistantEnabled('false'), false);
  assert.equal(parseStoredAiAssistantEnabled(false), false);

  assert.ok(prefsSrc.includes('readWebEnabled() : DEFAULT_AI_ASSISTANT_ENABLED'), 'AI Assistant floating window defaults to OFF');
  assert.ok(prefsSrc.includes('applyEnabled(readWebEnabled())'), 'Web storage refresh falls back to DEFAULT_AI_ASSISTANT_ENABLED');
  assert.ok(prefsSrc.includes('SecureStore.setItemAsync(API_CONFIG_KEY'), 'Native API key stored in SecureStore');
  assert.ok(floatingSrc.includes("AppState.addEventListener('change'") && floatingSrc.includes("addEventListener('visibilitychange'"),
    'FloatingAiAssistant hides automatically when backgrounded or hidden');
  assert.ok(floatingSrc.includes("import { Text, TextInput } from './ui-text'") && !floatingSrc.includes('<Modal'),
    'FloatingAiAssistant follows ui-text and zero raw Modal rules');
  assert.ok(settingSrc.includes('testID="settings-ai-assistant-row"') && settingSrc.includes('useAiAssistantEnabled'),
    'AiAssistantSetting wires SettingsSwitchRow to useAiAssistantEnabled');
  assert.ok(settingsScreenSrc.includes("{show('appearance', 'aiAssistant') ? <AiAssistantSetting /> : null}"),
    'SettingsScreen renders AiAssistantSetting in appearance');
  assert.ok(phonePagesSrc.includes("{ctx.show('appearance', 'aiAssistant') ? <AiAssistantSetting /> : null}"),
    'SettingsPhonePages renders AiAssistantSetting in mobile appearance');
  assert.ok(appSrc.includes('loadAiAssistantPrefs()') && appSrc.includes('<FloatingAiAssistant'),
    'App.tsx hydrates prefs and mounts FloatingAiAssistant');
  assert.equal((appSrc.match(/\{floatingAiAssistant\}/g) ?? []).length, 2,
    'App.tsx mounts FloatingAiAssistant in both desktop and mobile/login main shells');
}

console.log('PASS ai-assistant: config, multi-protocol requests, action parsing, local guide, geometry, settings toggle, i18n and lifecycle');
