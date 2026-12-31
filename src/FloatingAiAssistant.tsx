// In-app draggable edge-snapping AI Assistant floating orb & expandable chat/config window.
// Lives strictly inside the app window tree (never an OS system-wide overlay), so closing or
// backgrounding the app automatically hides it without occupying screen space.
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  KeyboardAvoidingView,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { elevated } from './elevation';
import { listenEscapeClose } from './escape-close';
import { Ionicons } from './icons';
import { useTranslation } from './i18n-react';
import './i18n-ai-assistant';
import { colors, onThemeChange, radius, spacing, themeMode, type as typeScale, weight } from './theme';
import { Text, TextInput } from './ui-text';
import type { HubProviderProtocol } from './hub-provider-management';
import {
  createPillDragHandlers,
  reclampPillOnResize,
  type FloatingPillBounds,
  type FloatingPillPosition,
} from './floating-call-pill-model';
import {
  AI_ASSISTANT_PRESETS,
  ASSISTANT_ORB_SIZE,
  assistantActionKey,
  assistantActionLabelKey,
  assistantActionRequiresSignIn,
  assistantPanelRect,
  defaultAssistantOrbPosition,
  isAssistantApiConfigured,
  matchLocalAssistantResponse,
  normalizeAssistantApiConfig,
  type AiAssistantApiConfig,
  type AssistantAction,
  type AssistantChatTurn,
  type AssistantContextInfo,
} from './ai-assistant-model';
import {
  clearAiAssistantApiConfig,
  saveAiAssistantApiConfig,
  useAiAssistantApiConfig,
  useAiAssistantEnabled,
} from './ai-assistant-prefs';
import { askAiAssistant, AssistantApiError } from './ai-assistant-api';

export interface FloatingAiAssistantProps {
  enabled?: boolean;
  topInset?: number;
  context: AssistantContextInfo;
  onExecuteAction: (action: AssistantAction) => void | Promise<void>;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions?: AssistantAction[];
  error?: boolean;
}

const PROTOCOL_OPTIONS: readonly { id: HubProviderProtocol; labelKey: string }[] = [
  { id: 'openai-chat-completions', labelKey: 'aiAssistant.config.protocol.openaiChat' },
  { id: 'openai-responses', labelKey: 'aiAssistant.config.protocol.openaiResp' },
  { id: 'anthropic-messages', labelKey: 'aiAssistant.config.protocol.anthropic' },
];

const STARTER_KEYS = [
  'aiAssistant.starter.setup',
  'aiAssistant.starter.theme',
  'aiAssistant.starter.language',
  'aiAssistant.starter.font',
] as const;

export default function FloatingAiAssistant({
  enabled = true,
  topInset = 0,
  context,
  onExecuteAction,
}: FloatingAiAssistantProps) {
  const prefEnabled = useAiAssistantEnabled();
  const apiConfig = useAiAssistantApiConfig();
  const { t, language } = useTranslation();
  const [themeTick, setThemeTick] = useState(0);
  useEffect(() => onThemeChange(() => setThemeTick(v => v + 1)), []);
  const s = useMemo(makeStyles, [themeTick]);

  // Hide automatically whenever the app leaves foreground on mobile or document becomes hidden.
  const [appForeground, setAppForeground] = useState(true);
  useEffect(() => {
    if (Platform.OS === 'web') {
      const doc = (globalThis as { document?: Document }).document;
      if (!doc?.addEventListener) return;
      const syncVis = () => {
        const visible = doc.visibilityState !== 'hidden';
        setAppForeground(visible);
        if (!visible) setOpen(false);
      };
      doc.addEventListener('visibilitychange', syncVis);
      return () => doc.removeEventListener('visibilitychange', syncVis);
    }
    const sub = AppState.addEventListener('change', state => {
      const active = state === 'active';
      setAppForeground(active);
      if (!active) setOpen(false);
    });
    return () => sub.remove();
  }, []);

  const visible = enabled && prefEnabled && appForeground;

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'chat' | 'config'>('chat');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [appliedKeys, setAppliedKeys] = useState<Record<string, 'applied' | 'dismissed'>>({});
  const [actionNotice, setActionNotice] = useState('');

  // Inline API config draft state
  const [protocol, setProtocol] = useState<HubProviderProtocol>(apiConfig?.protocol ?? 'openai-chat-completions');
  const [baseUrl, setBaseUrl] = useState(apiConfig?.baseUrl ?? 'https://api.openai.com/v1');
  const [modelName, setModelName] = useState(apiConfig?.model ?? 'gpt-4o-mini');
  const [apiKey, setApiKey] = useState(apiConfig?.apiKey ?? '');
  const [configError, setConfigError] = useState('');
  const [configNotice, setConfigNotice] = useState('');

  useEffect(() => {
    if (!open || mode !== 'config') return;
    if (apiConfig) {
      setProtocol(apiConfig.protocol);
      setBaseUrl(apiConfig.baseUrl);
      setModelName(apiConfig.model);
      setApiKey(apiConfig.apiKey);
    }
  }, [open, mode, apiConfig]);

  useEffect(() => {
    if (!visible) setOpen(false);
  }, [visible]);

  useEffect(() => {
    if (!open) return;
    return listenEscapeClose(() => {
      if (mode === 'config') setMode('chat');
      else setOpen(false);
    });
  }, [open, mode]);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => () => { abortRef.current?.abort(); }, []);

  // Draggable orb geometry (reusing floating-call-pill-model edge-snap contract)
  const { width, height } = useWindowDimensions();
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, bottom: 0, left: 0, right: 0 };
  const bounds: FloatingPillBounds = useMemo(
    () => ({
      width,
      height,
      topInset,
      bottomInset: insets.bottom,
      leftInset: insets.left,
      rightInset: insets.right,
      pillWidth: ASSISTANT_ORB_SIZE,
      pillHeight: ASSISTANT_ORB_SIZE,
    }),
    [width, height, topInset, insets.bottom, insets.left, insets.right],
  );

  const [dragging, setDragging] = useState(false);
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  const posRef = useRef<FloatingPillPosition>(defaultAssistantOrbPosition(bounds));
  const posAnim = useRef(new Animated.ValueXY({ x: posRef.current.x, y: posRef.current.y })).current;

  useEffect(() => {
    const next = reclampPillOnResize(posRef.current, bounds);
    posRef.current = next;
    posAnim.setValue({ x: next.x, y: next.y });
  }, [bounds, posAnim]);

  const dragHandlersRef = useRef<ReturnType<typeof createPillDragHandlers> | null>(null);
  if (!dragHandlersRef.current) {
    dragHandlersRef.current = createPillDragHandlers({
      getBounds: () => boundsRef.current,
      getPosition: () => posRef.current,
      onDragChange: setDragging,
      onMove: next => {
        posRef.current = next;
        posAnim.setValue({ x: next.x, y: next.y });
      },
      onSnap: next => {
        posRef.current = next;
        Animated.spring(posAnim, {
          toValue: { x: next.x, y: next.y },
          useNativeDriver: Platform.OS !== 'web',
          damping: 22,
          stiffness: 240,
          mass: 0.8,
          isInteraction: false,
        }).start();
      },
    });
  }
  const panResponder = useMemo(() => PanResponder.create(dragHandlersRef.current!), []);

  const hasApi = isAssistantApiConfigured(apiConfig);
  const scrollToBottom = useCallback(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 40);
  }, []);

  const sendMessage = useCallback(async (overrideText?: string) => {
    const text = (overrideText ?? draft).trim();
    if (!text || sending) return;
    setActionNotice('');
    setConfigNotice('');
    if (!overrideText) setDraft('');

    const userMsg: ChatMessage = { id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, role: 'user', text };
    const prevHistory: AssistantChatTurn[] = messages
      .filter(m => !m.error && m.text.trim().length > 0)
      .map(m => ({ role: m.role, text: m.text }));
    setMessages(prev => [...prev, userMsg]);
    scrollToBottom();

    // If user has NOT configured an API yet, serve the built-in ANet guide + config actions immediately.
    if (!hasApi || !apiConfig) {
      const local = matchLocalAssistantResponse(text, language, false);
      const replyMsg: ChatMessage = {
        id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: local.text,
        actions: local.actions.length ? local.actions : undefined,
      };
      setMessages(prev => [...prev, replyMsg]);
      scrollToBottom();
      return;
    }

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setSending(true);
    try {
      const result = await askAiAssistant({
        config: apiConfig,
        history: prevHistory,
        userMessage: text,
        lang: language,
        context,
        signal: ctrl.signal,
      });
      const replyMsg: ChatMessage = {
        id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: result.text,
        actions: result.actions.length ? result.actions : undefined,
      };
      setMessages(prev => [...prev, replyMsg]);
      scrollToBottom();
    } catch (err) {
      const code = err instanceof AssistantApiError ? err.code : 'unavailable';
      const key = code === 'credentials' ? 'aiAssistant.err.credentials'
        : code === 'invalid_input' ? 'aiAssistant.err.invalidInput'
          : code === 'bad_response' ? 'aiAssistant.err.badResponse'
            : code === 'aborted' ? 'aiAssistant.err.aborted'
              : 'aiAssistant.err.unavailable';
      setMessages(prev => [...prev, {
        id: `e_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: t(key),
        error: true,
      }]);
      scrollToBottom();
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
      setSending(false);
    }
  }, [draft, sending, messages, hasApi, apiConfig, language, context, t, scrollToBottom]);

  const handleApplyAction = useCallback(async (msgId: string, action: AssistantAction) => {
    const key = `${msgId}:${assistantActionKey(action)}`;
    if (assistantActionRequiresSignIn(action) && !context.signedIn) {
      setActionNotice(t('aiAssistant.action.needSignIn'));
      return;
    }
    setActionNotice('');
    await onExecuteAction(action);
    setAppliedKeys(prev => ({ ...prev, [key]: 'applied' }));
    if (action.kind === 'navigate' && bounds.width < 640) {
      setOpen(false);
    }
  }, [context.signedIn, onExecuteAction, t, bounds.width]);

  const handleDismissAction = useCallback((msgId: string, action: AssistantAction) => {
    const key = `${msgId}:${assistantActionKey(action)}`;
    setAppliedKeys(prev => ({ ...prev, [key]: 'dismissed' }));
  }, []);

  const handleSaveConfig = useCallback(async () => {
    setConfigError('');
    setConfigNotice('');
    const checked = normalizeAssistantApiConfig({ protocol, baseUrl, model: modelName, apiKey });
    if (!checked.ok) {
      setConfigError(t(`aiAssistant.config.err.${checked.error}`));
      return;
    }
    await saveAiAssistantApiConfig(checked.config);
    setConfigNotice(t('aiAssistant.config.saved'));
    setMode('chat');
  }, [protocol, baseUrl, modelName, apiKey, t]);

  const handleClearConfig = useCallback(async () => {
    setConfigError('');
    await clearAiAssistantApiConfig();
    setApiKey('');
    setConfigNotice(t('aiAssistant.config.cleared'));
    setMode('chat');
  }, [t]);

  if (!visible) return null;

  const panelRect = assistantPanelRect(bounds, posRef.current);
  const webDragStyle = Platform.OS === 'web'
    ? ({ cursor: dragging ? 'grabbing' : 'grab', touchAction: 'none', userSelect: 'none' } as any)
    : undefined;
  const surfaceBg = themeMode() === 'dark' ? colors.floatingBg : colors.card;

  return (
    <View pointerEvents="box-none" style={s.overlay} testID="ai-assistant-overlay">
      {open ? (
        <Pressable
          testID="ai-assistant-backdrop"
          accessibilityRole="button"
          accessibilityLabel={t('aiAssistant.btn.close')}
          onPress={() => setOpen(false)}
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      {open ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[
            s.panelWrap,
            {
              left: panelRect.left,
              top: panelRect.top,
              width: panelRect.width,
              height: panelRect.height,
            },
          ]}
        >
          <View
            testID="ai-assistant-panel"
            style={[s.panel, { backgroundColor: surfaceBg }, elevated('floating') as any]}
          >
            <View style={s.header}>
              <View style={s.headerLeft}>
                <View style={s.brandBadge}>
                  <Ionicons name="sparkles" size={16} color={colors.onSolid} />
                </View>
                <View style={s.flex}>
                  <Text numberOfLines={1} style={s.headerTitle}>{t('aiAssistant.title')}</Text>
                  <Text numberOfLines={1} style={s.headerSub}>
                    {hasApi && apiConfig
                      ? t('aiAssistant.mode.api', { model: apiConfig.model })
                      : t('aiAssistant.mode.local')}
                  </Text>
                </View>
              </View>
              <View style={s.headerActions}>
                <Pressable
                  testID="ai-assistant-config-btn"
                  accessibilityRole="button"
                  accessibilityLabel={t(mode === 'config' ? 'aiAssistant.btn.back' : 'aiAssistant.btn.config')}
                  onPress={() => { setConfigError(''); setMode(m => (m === 'config' ? 'chat' : 'config')); }}
                  style={({ pressed }) => [s.headerIconBtn, mode === 'config' && s.headerIconActive, pressed && s.pressed]}
                >
                  <Ionicons name={mode === 'config' ? 'chatbubble-ellipses-outline' : 'settings-outline'} size={18} color={mode === 'config' ? colors.accent : colors.textSecondary} />
                </Pressable>
                {mode === 'chat' && messages.length > 0 ? (
                  <Pressable
                    testID="ai-assistant-clear-btn"
                    accessibilityRole="button"
                    accessibilityLabel={t('aiAssistant.btn.clear')}
                    onPress={() => { abortRef.current?.abort(); setSending(false); setMessages([]); setAppliedKeys({}); setActionNotice(''); }}
                    style={({ pressed }) => [s.headerIconBtn, pressed && s.pressed]}
                  >
                    <Ionicons name="trash-outline" size={17} color={colors.textSecondary} />
                  </Pressable>
                ) : null}
                <Pressable
                  testID="ai-assistant-close-btn"
                  accessibilityRole="button"
                  accessibilityLabel={t('aiAssistant.btn.close')}
                  onPress={() => setOpen(false)}
                  style={({ pressed }) => [s.headerIconBtn, pressed && s.pressed]}
                >
                  <Ionicons name="close" size={19} color={colors.textSecondary} />
                </Pressable>
              </View>
            </View>

            {mode === 'config' ? (
              <ScrollView
                testID="ai-assistant-config-view"
                style={s.flex}
                contentContainerStyle={s.configBody}
                keyboardShouldPersistTaps="handled"
              >
                <Text style={s.configTitle}>{t('aiAssistant.config.title')}</Text>
                <Text style={s.configNote}>{t('aiAssistant.config.note')}</Text>

                <Text style={s.fieldLabel}>{t('aiAssistant.config.presets')}</Text>
                <View style={s.chipWrap}>
                  {AI_ASSISTANT_PRESETS.map(preset => {
                    const active = baseUrl.trim().replace(/\/+$/, '') === preset.baseUrl && protocol === preset.protocol;
                    return (
                      <Pressable
                        key={preset.id}
                        testID={`ai-assistant-preset-${preset.id}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        aria-selected={active}
                        onPress={() => {
                          setProtocol(preset.protocol);
                          setBaseUrl(preset.baseUrl);
                          setModelName(preset.model);
                          setConfigError('');
                        }}
                        style={({ pressed }) => [s.chip, active && s.chipActive, pressed && s.pressed]}
                      >
                        <Text style={[s.chipText, active && s.chipTextActive]}>{preset.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={s.fieldLabel}>{t('aiAssistant.config.protocol')}</Text>
                <View style={s.chipWrap}>
                  {PROTOCOL_OPTIONS.map(opt => {
                    const active = protocol === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        testID={`ai-assistant-protocol-${opt.id}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        aria-selected={active}
                        onPress={() => { setProtocol(opt.id); setConfigError(''); }}
                        style={({ pressed }) => [s.chip, active && s.chipActive, pressed && s.pressed]}
                      >
                        <Text style={[s.chipText, active && s.chipTextActive]}>{t(opt.labelKey)}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={s.fieldLabel}>{t('aiAssistant.config.baseUrl')}</Text>
                <TextInput
                  testID="ai-assistant-base-url-input"
                  value={baseUrl}
                  onChangeText={v => { setBaseUrl(v); setConfigError(''); }}
                  placeholder={t('aiAssistant.config.baseUrlPlaceholder')}
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={s.inputField}
                />

                <Text style={s.fieldLabel}>{t('aiAssistant.config.model')}</Text>
                <TextInput
                  testID="ai-assistant-model-input"
                  value={modelName}
                  onChangeText={v => { setModelName(v); setConfigError(''); }}
                  placeholder={t('aiAssistant.config.modelPlaceholder')}
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={s.inputField}
                />

                <Text style={s.fieldLabel}>{t('aiAssistant.config.apiKey')}</Text>
                <TextInput
                  testID="ai-assistant-api-key-input"
                  value={apiKey}
                  onChangeText={v => { setApiKey(v); setConfigError(''); }}
                  placeholder={t('aiAssistant.config.apiKeyPlaceholder')}
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={s.inputField}
                />

                {configError ? (
                  <Text testID="ai-assistant-config-error" accessibilityRole="alert" style={s.errorText}>
                    {configError}
                  </Text>
                ) : null}

                <View style={s.configFooter}>
                  {hasApi ? (
                    <Pressable
                      testID="ai-assistant-config-clear"
                      accessibilityRole="button"
                      onPress={() => { void handleClearConfig(); }}
                      style={({ pressed }) => [s.secondaryBtn, pressed && s.pressed]}
                    >
                      <Text style={s.secondaryBtnText}>{t('aiAssistant.config.clear')}</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    testID="ai-assistant-config-save"
                    accessibilityRole="button"
                    onPress={() => { void handleSaveConfig(); }}
                    style={({ pressed }) => [s.primaryBtn, s.flex, pressed && s.pressed]}
                  >
                    <Text style={s.primaryBtnText}>{t('aiAssistant.config.save')}</Text>
                  </Pressable>
                </View>
              </ScrollView>
            ) : (
              <>
                {!hasApi ? (
                  <View style={s.banner} testID="ai-assistant-api-banner">
                    <Text style={[s.bannerText, s.flex]}>{t('aiAssistant.banner.needApi')}</Text>
                    <Pressable
                      testID="ai-assistant-banner-config-btn"
                      accessibilityRole="button"
                      onPress={() => setMode('config')}
                      style={({ pressed }) => [s.bannerBtn, pressed && s.pressed]}
                    >
                      <Text style={s.bannerBtnText}>{t('aiAssistant.banner.configNow')}</Text>
                    </Pressable>
                  </View>
                ) : null}

                {configNotice ? (
                  <View style={s.noticeBar} testID="ai-assistant-notice">
                    <Ionicons name="checkmark-circle" size={14} color={colors.running} />
                    <Text style={[s.noticeText, s.flex]}>{configNotice}</Text>
                  </View>
                ) : null}

                {actionNotice ? (
                  <View style={s.noticeBar} testID="ai-assistant-action-notice">
                    <Ionicons name="information-circle-outline" size={14} color={colors.accent} />
                    <Text style={[s.noticeText, s.flex]}>{actionNotice}</Text>
                  </View>
                ) : null}

                <ScrollView
                  ref={scrollRef}
                  testID="ai-assistant-messages"
                  style={s.flex}
                  contentContainerStyle={s.messageList}
                  keyboardShouldPersistTaps="handled"
                >
                  {messages.length === 0 ? (
                    <View style={s.welcomeWrap}>
                      <Text style={s.welcomeTitle}>{t('aiAssistant.welcome.title')}</Text>
                      <Text style={s.welcomeSub}>
                        {t(hasApi ? 'aiAssistant.welcome.subApi' : 'aiAssistant.welcome.subLocal')}
                      </Text>
                      <View style={s.starterList}>
                        {STARTER_KEYS.map(key => (
                          <Pressable
                            key={key}
                            testID={`ai-assistant-starter-${key.split('.').pop()}`}
                            accessibilityRole="button"
                            onPress={() => { void sendMessage(t(key)); }}
                            style={({ pressed }) => [s.starterBtn, pressed && s.pressed]}
                          >
                            <Ionicons name="sparkles-outline" size={14} color={colors.accent} />
                            <Text style={[s.starterText, s.flex]}>{t(key)}</Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  ) : (
                    messages.map(msg => {
                      const isUser = msg.role === 'user';
                      return (
                        <View key={msg.id} style={[s.msgRow, isUser ? s.msgRowUser : s.msgRowAssistant]}>
                          {msg.text ? (
                            <View style={[s.bubble, isUser ? s.bubbleUser : s.bubbleAssistant, msg.error && s.bubbleError]}>
                              <Text selectable style={[s.bubbleText, isUser ? s.bubbleTextUser : s.bubbleTextAssistant, msg.error && s.bubbleErrorText]}>
                                {msg.text}
                              </Text>
                            </View>
                          ) : null}
                          {msg.actions?.length ? (
                            <View style={s.actionsWrap}>
                              {msg.actions.map(action => {
                                const stateKey = `${msg.id}:${assistantActionKey(action)}`;
                                const state = appliedKeys[stateKey];
                                if (state === 'dismissed') return null;
                                const isDone = state === 'applied';
                                return (
                                  <View key={stateKey} style={s.actionCard} testID={`ai-assistant-action-${action.kind}`}>
                                    <View style={s.actionCardHead}>
                                      <Ionicons name="options-outline" size={15} color={colors.accent} />
                                      <Text style={[s.actionCardLabel, s.flex]}>{t(assistantActionLabelKey(action))}</Text>
                                    </View>
                                    <View style={s.actionCardBtns}>
                                      <Pressable
                                        testID={`ai-assistant-apply-${action.kind}`}
                                        accessibilityRole="button"
                                        disabled={isDone}
                                        onPress={() => { void handleApplyAction(msg.id, action); }}
                                        style={({ pressed }) => [s.actionApplyBtn, isDone && s.actionAppliedBtn, pressed && !isDone && s.pressed]}
                                      >
                                        <Text style={[s.actionApplyText, isDone && s.actionAppliedText]}>
                                          {t(isDone ? 'aiAssistant.action.applied' : 'aiAssistant.action.apply')}
                                        </Text>
                                      </Pressable>
                                      {!isDone ? (
                                        <Pressable
                                          accessibilityRole="button"
                                          onPress={() => handleDismissAction(msg.id, action)}
                                          style={({ pressed }) => [s.actionDismissBtn, pressed && s.pressed]}
                                        >
                                          <Text style={s.actionDismissText}>{t('aiAssistant.action.dismiss')}</Text>
                                        </Pressable>
                                      ) : null}
                                    </View>
                                  </View>
                                );
                              })}
                            </View>
                          ) : null}
                        </View>
                      );
                    })
                  )}
                  {sending ? (
                    <View style={s.thinkingRow} testID="ai-assistant-thinking">
                      <ActivityIndicator size="small" color={colors.accent} />
                      <Text style={s.thinkingText}>{t('aiAssistant.thinking')}</Text>
                    </View>
                  ) : null}
                </ScrollView>

                <View style={s.composer}>
                  <TextInput
                    testID="ai-assistant-input"
                    value={draft}
                    onChangeText={setDraft}
                    placeholder={t('aiAssistant.input.placeholder')}
                    placeholderTextColor={colors.textMuted}
                    multiline={Platform.OS !== 'web'}
                    returnKeyType="send"
                    onSubmitEditing={() => { if (!sending) void sendMessage(); }}
                    onKeyPress={e => {
                      if (Platform.OS === 'web' && e.nativeEvent.key === 'Enter' && !(e.nativeEvent as any).shiftKey) {
                        e.preventDefault?.();
                        if (!sending) void sendMessage();
                      }
                    }}
                    style={[s.composerInput, s.flex]}
                  />
                  {sending ? (
                    <Pressable
                      testID="ai-assistant-stop-btn"
                      accessibilityRole="button"
                      accessibilityLabel={t('aiAssistant.btn.stop')}
                      onPress={() => abortRef.current?.abort()}
                      style={({ pressed }) => [s.sendBtn, s.stopBtn, pressed && s.pressed]}
                    >
                      <Ionicons name="stop" size={16} color={colors.onSolid} />
                    </Pressable>
                  ) : (
                    <Pressable
                      testID="ai-assistant-send-btn"
                      accessibilityRole="button"
                      accessibilityLabel={t('aiAssistant.btn.send')}
                      disabled={!draft.trim()}
                      onPress={() => { void sendMessage(); }}
                      style={({ pressed }) => [s.sendBtn, !draft.trim() && s.sendBtnDisabled, pressed && s.pressed]}
                    >
                      <Ionicons name="arrow-up" size={18} color={colors.onSolid} />
                    </Pressable>
                  )}
                </View>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      ) : null}

      {!open ? (
        <Animated.View
          testID="ai-assistant-orb-wrap"
          {...panResponder.panHandlers}
          style={[
            s.orbWrap,
            { transform: posAnim.getTranslateTransform() },
            webDragStyle,
          ]}
        >
          <Pressable
            testID="ai-assistant-orb"
            accessibilityRole="button"
            accessibilityLabel={t('aiAssistant.orb.label')}
            accessibilityHint={t('aiAssistant.orb.hint')}
            onPress={() => {
              if (!dragHandlersRef.current?.recentlyDragged()) setOpen(true);
            }}
            style={({ pressed }) => [
              s.orb,
              elevated('floating') as any,
              pressed && s.pressed,
            ]}
          >
            <Ionicons name="sparkles" size={22} color={colors.onSolid} />
            {hasApi ? <View style={s.orbReadyDot} /> : null}
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

const makeStyles = () => StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 45,
    elevation: 45,
  },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.72 },
  orbWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: ASSISTANT_ORB_SIZE,
    height: ASSISTANT_ORB_SIZE,
  },
  orb: {
    width: ASSISTANT_ORB_SIZE,
    height: ASSISTANT_ORB_SIZE,
    borderRadius: radius.pill,
    backgroundColor: colors.solidBrand,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbReadyDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 9,
    height: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.running,
    borderWidth: 1.5,
    borderColor: colors.solidBrand,
  },
  panelWrap: {
    position: 'absolute',
  },
  panel: {
    flex: 1,
    borderRadius: radius.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  brandBadge: {
    width: 30,
    height: 30,
    borderRadius: radius.pill,
    backgroundColor: colors.solidBrand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: colors.text,
    fontSize: typeScale.body,
    fontWeight: weight.strong,
  },
  headerSub: {
    color: colors.textSecondary,
    fontSize: typeScale.caption,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  headerIconBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.item,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerIconActive: {
    backgroundColor: colors.tonalBg,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: colors.tonalBg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  bannerText: {
    color: colors.textSecondary,
    fontSize: typeScale.caption,
    lineHeight: 16,
  },
  bannerBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radius.item,
    backgroundColor: colors.solidBrand,
  },
  bannerBtnText: {
    color: colors.onSolid,
    fontSize: typeScale.caption,
    fontWeight: weight.strong,
  },
  noticeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    backgroundColor: colors.subtleFill,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  noticeText: {
    color: colors.textSecondary,
    fontSize: typeScale.caption,
  },
  messageList: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  welcomeWrap: {
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  welcomeTitle: {
    color: colors.text,
    fontSize: typeScale.title,
    fontWeight: weight.strong,
  },
  welcomeSub: {
    color: colors.textSecondary,
    fontSize: typeScale.small,
    lineHeight: 20,
  },
  starterList: {
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  starterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.control,
    backgroundColor: colors.subtleFill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  starterText: {
    color: colors.text,
    fontSize: typeScale.small,
  },
  msgRow: {
    gap: spacing.xs,
  },
  msgRowUser: {
    alignItems: 'flex-end',
  },
  msgRowAssistant: {
    alignItems: 'flex-start',
  },
  bubble: {
    maxWidth: '90%',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.control,
  },
  bubbleUser: {
    backgroundColor: colors.bubbleMine,
  },
  bubbleAssistant: {
    backgroundColor: colors.subtleFill,
  },
  bubbleError: {
    borderWidth: 1,
    borderColor: colors.failed,
  },
  bubbleText: {
    fontSize: typeScale.small,
    lineHeight: 20,
  },
  bubbleTextUser: {
    color: colors.onBubbleMine,
  },
  bubbleTextAssistant: {
    color: colors.text,
  },
  bubbleErrorText: {
    color: colors.failed,
  },
  actionsWrap: {
    width: '92%',
    gap: spacing.xs,
  },
  actionCard: {
    padding: spacing.sm,
    borderRadius: radius.control,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  actionCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  actionCardLabel: {
    color: colors.text,
    fontSize: typeScale.small,
    fontWeight: weight.medium,
  },
  actionCardBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  actionApplyBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.item,
    backgroundColor: colors.solidBrand,
  },
  actionAppliedBtn: {
    backgroundColor: colors.tonalBg,
  },
  actionApplyText: {
    color: colors.onSolid,
    fontSize: typeScale.caption,
    fontWeight: weight.strong,
  },
  actionAppliedText: {
    color: colors.accent,
  },
  actionDismissBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.item,
  },
  actionDismissText: {
    color: colors.textSecondary,
    fontSize: typeScale.caption,
  },
  thinkingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  thinkingText: {
    color: colors.textSecondary,
    fontSize: typeScale.caption,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.xs,
    padding: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  composerInput: {
    minHeight: 38,
    maxHeight: 100,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.control,
    backgroundColor: colors.inputBg,
    color: colors.text,
    fontSize: typeScale.small,
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.solidBrand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopBtn: {
    backgroundColor: colors.failed,
  },
  sendBtnDisabled: {
    opacity: 0.4,
  },
  configBody: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  configTitle: {
    color: colors.text,
    fontSize: typeScale.title,
    fontWeight: weight.strong,
  },
  configNote: {
    color: colors.textSecondary,
    fontSize: typeScale.caption,
    lineHeight: 18,
  },
  fieldLabel: {
    color: colors.textSecondary,
    fontSize: typeScale.caption,
    fontWeight: weight.strong,
    marginTop: spacing.xs,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.item,
    backgroundColor: colors.subtleFill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.tonalBg,
    borderColor: colors.accent,
  },
  chipText: {
    color: colors.textSecondary,
    fontSize: typeScale.caption,
  },
  chipTextActive: {
    color: colors.accent,
    fontWeight: weight.strong,
  },
  inputField: {
    minHeight: 38,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.control,
    backgroundColor: colors.inputBg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    color: colors.text,
    fontSize: typeScale.small,
  },
  errorText: {
    color: colors.failed,
    fontSize: typeScale.caption,
  },
  configFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  primaryBtn: {
    minHeight: 40,
    borderRadius: radius.control,
    backgroundColor: colors.solidBrand,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  primaryBtnText: {
    color: colors.onSolid,
    fontSize: typeScale.small,
    fontWeight: weight.strong,
  },
  secondaryBtn: {
    minHeight: 40,
    borderRadius: radius.control,
    backgroundColor: colors.subtleFill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  secondaryBtnText: {
    color: colors.textSecondary,
    fontSize: typeScale.small,
    fontWeight: weight.medium,
  },
});
