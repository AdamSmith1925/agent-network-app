// Pure logic for the in-app floating AI Assistant: API config normalization, presets,
// ANet product knowledge & system prompt, structured client config action parsing,
// offline local guide fallback, and responsive floating orb/panel geometry.
import type { HubProviderProtocol } from './hub-provider-management';
import { containsCredential, localHttp, modelText } from './guided-setup';
import type { ThemePreference } from './theme';
import type { LanguagePreference } from './i18n';
import type { DensityPref, FontSizePref } from './ui-scale';
import { pillPlayableRect, type FloatingPillBounds, type FloatingPillPosition } from './floating-call-pill-model';

export const ASSISTANT_ORB_SIZE = 52;
export const ASSISTANT_MAX_HISTORY = 12;
export const DEFAULT_AI_ASSISTANT_ENABLED = false;

export function parseStoredAiAssistantEnabled(raw: string | boolean | null | undefined): boolean {
  if (raw === true || raw === 'true') return true;
  if (raw === false || raw === 'false') return false;
  return DEFAULT_AI_ASSISTANT_ENABLED;
}

export interface AiAssistantApiConfig {
  protocol: HubProviderProtocol;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface AiAssistantPreset {
  id: 'openai' | 'deepseek' | 'minimax' | 'anthropic' | 'ollama' | 'custom';
  label: string;
  protocol: HubProviderProtocol;
  baseUrl: string;
  model: string;
}

export const AI_ASSISTANT_PRESETS: readonly AiAssistantPreset[] = [
  { id: 'openai', label: 'OpenAI', protocol: 'openai-chat-completions', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { id: 'deepseek', label: 'DeepSeek', protocol: 'openai-chat-completions', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { id: 'minimax', label: 'MiniMax', protocol: 'openai-chat-completions', baseUrl: 'https://api.minimax.chat/v1', model: 'MiniMax-M2.5' },
  { id: 'anthropic', label: 'Anthropic', protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-5' },
  { id: 'ollama', label: 'Ollama', protocol: 'openai-chat-completions', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5' },
];

export type AssistantNavTarget =
  | 'settings'
  | 'settings_appearance'
  | 'settings_account'
  | 'settings_shortcuts'
  | 'settings_about'
  | 'agents'
  | 'org'
  | 'tasks'
  | 'schedules'
  | 'usage'
  | 'providers'
  | 'quick_create';

export type AssistantAction =
  | { kind: 'set_theme'; mode: ThemePreference }
  | { kind: 'set_language'; lang: LanguagePreference }
  | { kind: 'set_font_scale'; font: FontSizePref }
  | { kind: 'set_density'; density: DensityPref }
  | { kind: 'set_model_display'; show: boolean }
  | { kind: 'set_assistant_visible'; enabled: boolean }
  | { kind: 'navigate'; target: AssistantNavTarget };

export interface AssistantChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantContextInfo {
  signedIn: boolean;
  platform: 'desktop' | 'mobile' | 'web';
  theme: ThemePreference;
  language: LanguagePreference;
  currentScreen: string;
}

export type ApiConfigValidationResult =
  | { ok: true; config: AiAssistantApiConfig }
  | { ok: false; error: 'url' | 'model' | 'key' };

const PROTOCOLS = new Set<HubProviderProtocol>(['openai-chat-completions', 'openai-responses', 'anthropic-messages']);
const ENDPOINT_SUFFIX: Record<HubProviderProtocol, string> = {
  'openai-chat-completions': '/chat/completions',
  'openai-responses': '/responses',
  'anthropic-messages': '/v1/messages',
};

export function normalizeAssistantApiConfig(raw: Partial<AiAssistantApiConfig> | null | undefined): ApiConfigValidationResult {
  const protocol: HubProviderProtocol = raw?.protocol && PROTOCOLS.has(raw.protocol)
    ? raw.protocol
    : 'openai-chat-completions';
  const rawUrl = typeof raw?.baseUrl === 'string' ? raw.baseUrl.trim() : '';
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'url' };
  }
  const isLocal = localHttp(parsed, true);
  if ((parsed.protocol !== 'https:' && !isLocal) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { ok: false, error: 'url' };
  }
  const baseUrl = rawUrl.replace(/\/+$/, '');
  const model = typeof raw?.model === 'string' ? raw.model.trim() : '';
  if (!model || model.length > 160 || /[\r\n]/.test(model)) {
    return { ok: false, error: 'model' };
  }
  const apiKey = typeof raw?.apiKey === 'string' ? raw.apiKey.trim().replace(/^Bearer\s+/i, '') : '';
  if (!isLocal && !apiKey) {
    return { ok: false, error: 'key' };
  }
  if (/[\r\n]/.test(apiKey)) {
    return { ok: false, error: 'key' };
  }
  return { ok: true, config: { protocol, baseUrl, model, apiKey } };
}

export function isAssistantApiConfigured(config: AiAssistantApiConfig | null | undefined): config is AiAssistantApiConfig {
  return !!config && normalizeAssistantApiConfig(config).ok;
}

export function buildAssistantSystemPrompt(lang: 'zh' | 'en', ctx: AssistantContextInfo): string {
  const replyLang = lang === 'zh' ? 'Simplified Chinese (简体中文)' : 'English';
  return [
    `You are the built-in ANet AI Assistant inside the ANet client app. Reply concisely and clearly in ${replyLang}.`,
    'Your role: answer any question about ANet software usage, troubleshooting, and configuration, and offer safe one-click client configuration actions when helpful.',
    '',
    'Key ANet product facts:',
    '- ANet (Agent Network) connects desktop (macOS/Windows/Linux), mobile (iOS/Android), Web, and HarmonyOS clients to Hub networks and AI Agent nodes.',
    '- Users can start with a Local Workspace (embedded Hub on desktop, zero server needed) or connect to Cloud / Private Hub.',
    '- Nodes / Agents: users create nodes via the Create Node wizard (supports Claude Code, Codex, Gemini, Antigravity/agy, OpenCode, Grok, Pi CLI, etc.). Hub model providers & secrets can be managed in Settings / Server management.',
    '- Core tabs: Agents (1:1 chat, group chat, BTW side threads via right-click/long-press, re-edit message, emoji picker, voice input), Tasks (Kanban/List/Gantt/Calendar), Organization (departments, whole-org & department goals), Scheduled Tasks (cron/one-shot), and Token Usage Rankings.',
    '- Settings → Appearance lets users adjust Theme (light/dark/system + theme styles), Language (zh/en/system), Font size, UI density, Model display, Sidebar rail, and toggle this AI Assistant floating window.',
    '- Multi-account: Settings → Account supports switching accounts, Sign out (keeps local history/records), or Remove account.',
    '',
    `Current client state: signedIn=${ctx.signedIn}, platform=${ctx.platform}, theme=${ctx.theme}, language=${ctx.language}, screen=${ctx.currentScreen}.`,
    '',
    'When the user asks to change a supported client setting or open a screen, explain briefly and append one or more fenced `anet-action` JSON blocks (never claim it is already applied—the app shows a confirmation card for the user to click):',
    'Supported JSON schemas:',
    '- {"kind":"set_theme","mode":"light"|"dark"|"system"}',
    '- {"kind":"set_language","lang":"zh"|"en"|"system"}',
    '- {"kind":"set_font_scale","font":"small"|"standard"|"large"|"xlarge"}',
    '- {"kind":"set_density","density":"denser"|"compact"|"standard"|"comfortable"}',
    '- {"kind":"set_model_display","show":true|false}',
    '- {"kind":"set_assistant_visible","enabled":true|false}',
    '- {"kind":"navigate","target":"settings"|"settings_appearance"|"settings_account"|"settings_shortcuts"|"settings_about"|"agents"|"org"|"tasks"|"schedules"|"usage"|"providers"|"quick_create"}',
    '',
    'Never ask the user to paste Hub tokens or passwords into chat. Never fabricate non-existent actions.',
  ].join('\n');
}

export function buildAssistantChatRequest(
  config: AiAssistantApiConfig,
  history: readonly AssistantChatTurn[],
  userMessage: string,
  lang: 'zh' | 'en',
  ctx: AssistantContextInfo,
  maxTokens = 1200,
): { url: string; headers: Record<string, string>; body: string } {
  const checked = normalizeAssistantApiConfig(config);
  if (!checked.ok) throw new Error('invalid_config');
  const m = checked.config;
  const systemPrompt = buildAssistantSystemPrompt(lang, ctx);
  const recent = history
    .filter(turn => turn.text.trim().length > 0 && !containsCredential(turn.text, m.apiKey))
    .slice(-ASSISTANT_MAX_HISTORY);
  const messages = [...recent.map(t => ({ role: t.role, content: t.text })), { role: 'user' as const, content: userMessage.trim() }];

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const anthropic = m.protocol === 'anthropic-messages';
  if (anthropic) headers['anthropic-version'] = '2023-06-01';
  if (m.apiKey) {
    if (anthropic) headers['x-api-key'] = m.apiKey;
    else headers.Authorization = 'Bearer ' + m.apiKey;
  }

  const base = m.protocol === 'anthropic-messages'
    ? m.baseUrl.replace(/\/v1$/i, '')
    : m.baseUrl;
  const url = base + ENDPOINT_SUFFIX[m.protocol];

  const payload = m.protocol === 'anthropic-messages'
    ? { model: m.model, system: systemPrompt, messages, max_tokens: maxTokens }
    : m.protocol === 'openai-responses'
      ? {
          model: m.model,
          instructions: systemPrompt,
          input: messages.map(item => ({ role: item.role, content: item.content })),
          max_output_tokens: maxTokens,
          store: false,
        }
      : {
          model: m.model,
          messages: [{ role: 'system', content: systemPrompt }, ...messages],
          max_tokens: maxTokens,
          stream: false,
        };

  return { url, headers, body: JSON.stringify(payload) };
}

export function extractAssistantModelText(response: unknown, protocol: HubProviderProtocol): string {
  return modelText(response, protocol);
}

const VALID_THEMES = new Set<ThemePreference>(['light', 'dark', 'system']);
const VALID_LANGS = new Set<LanguagePreference>(['zh', 'en', 'system']);
const VALID_FONTS = new Set<FontSizePref>(['small', 'standard', 'large', 'xlarge']);
const VALID_DENSITIES = new Set<DensityPref>(['denser', 'compact', 'standard', 'comfortable']);
const VALID_NAV = new Set<AssistantNavTarget>([
  'settings', 'settings_appearance', 'settings_account', 'settings_shortcuts', 'settings_about',
  'agents', 'org', 'tasks', 'schedules', 'usage', 'providers', 'quick_create',
]);

export function validateAssistantAction(raw: unknown): AssistantAction | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  switch (obj.kind) {
    case 'set_theme':
      return typeof obj.mode === 'string' && VALID_THEMES.has(obj.mode as ThemePreference)
        ? { kind: 'set_theme', mode: obj.mode as ThemePreference }
        : null;
    case 'set_language':
      return typeof obj.lang === 'string' && VALID_LANGS.has(obj.lang as LanguagePreference)
        ? { kind: 'set_language', lang: obj.lang as LanguagePreference }
        : null;
    case 'set_font_scale':
      return typeof obj.font === 'string' && VALID_FONTS.has(obj.font as FontSizePref)
        ? { kind: 'set_font_scale', font: obj.font as FontSizePref }
        : null;
    case 'set_density':
      return typeof obj.density === 'string' && VALID_DENSITIES.has(obj.density as DensityPref)
        ? { kind: 'set_density', density: obj.density as DensityPref }
        : null;
    case 'set_model_display':
      return typeof obj.show === 'boolean' ? { kind: 'set_model_display', show: obj.show } : null;
    case 'set_assistant_visible':
      return typeof obj.enabled === 'boolean' ? { kind: 'set_assistant_visible', enabled: obj.enabled } : null;
    case 'navigate':
      return typeof obj.target === 'string' && VALID_NAV.has(obj.target as AssistantNavTarget)
        ? { kind: 'navigate', target: obj.target as AssistantNavTarget }
        : null;
    default:
      return null;
  }
}

export function assistantActionKey(action: AssistantAction): string {
  return JSON.stringify(action);
}

export function assistantActionLabelKey(action: AssistantAction): string {
  switch (action.kind) {
    case 'set_theme': return `aiAssistant.action.theme.${action.mode}`;
    case 'set_language': return `aiAssistant.action.lang.${action.lang}`;
    case 'set_font_scale': return `aiAssistant.action.font.${action.font}`;
    case 'set_density': return `aiAssistant.action.density.${action.density}`;
    case 'set_model_display': return action.show ? 'aiAssistant.action.modelDisplay.on' : 'aiAssistant.action.modelDisplay.off';
    case 'set_assistant_visible': return action.enabled ? 'aiAssistant.action.assistant.on' : 'aiAssistant.action.assistant.off';
    case 'navigate': return `aiAssistant.action.nav.${action.target}`;
  }
}

export function assistantActionRequiresSignIn(action: AssistantAction): boolean {
  if (action.kind === 'set_model_display') return true;
  if (action.kind === 'navigate') return true;
  return false;
}

export function parseAssistantReply(rawText: string): { text: string; actions: AssistantAction[] } {
  const actions: AssistantAction[] = [];
  const seen = new Set<string>();
  const fence = /```anet-action\s*([\s\S]*?)```/gi;
  const cleaned = rawText.replace(fence, (_full, body: string) => {
    try {
      const parsed = JSON.parse(body.trim());
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        const valid = validateAssistantAction(item);
        if (!valid) continue;
        const key = assistantActionKey(valid);
        if (!seen.has(key)) {
          seen.add(key);
          actions.push(valid);
        }
      }
    } catch {
      // Ignore malformed action blocks safely.
    }
    return '';
  }).replace(/\n{3,}/g, '\n\n').trim();
  return { text: cleaned, actions };
}

export interface LocalAssistantMatch {
  matched: boolean;
  text: string;
  actions: AssistantAction[];
}

export function matchLocalAssistantResponse(
  input: string,
  lang: 'zh' | 'en',
  hasApiConfigured: boolean,
): LocalAssistantMatch {
  const q = input.trim().toLowerCase();
  const zh = lang === 'zh';

  // 1. Hide / disable floating assistant
  if (/(关闭|隐藏|关掉|取消|不要).*(悬浮|助手|浮窗|球)|(hide|disable|turn off|close).*(assistant|floating|orb)/i.test(q)) {
    return {
      matched: true,
      text: zh
        ? '你可以在「设置 → 外观 → AI 助手悬浮窗」随时关闭或重新开启此悬浮窗，也可以点下方卡片立即隐藏。'
        : 'You can toggle the floating AI Assistant anytime in Settings → Appearance, or click below to hide it now.',
      actions: [
        { kind: 'set_assistant_visible', enabled: false },
        { kind: 'navigate', target: 'settings_appearance' },
      ],
    };
  }

  // 2. Theme switching
  if (/(深色|暗色|夜间|黑夜|dark\s*(mode|theme)?)/i.test(q) && /(主题|模式|外观|切|换|改|变|switch|theme|mode|dark)/i.test(q)) {
    return {
      matched: true,
      text: zh ? '已为你准备好切换到「深色主题」，点击下方按钮即可生效。' : 'Ready to switch to Dark theme. Click Apply below to take effect.',
      actions: [{ kind: 'set_theme', mode: 'dark' }],
    };
  }
  if (/(浅色|亮色|白色|日间|light\s*(mode|theme)?)/i.test(q) && /(主题|模式|外观|切|换|改|变|switch|theme|mode|light)/i.test(q)) {
    return {
      matched: true,
      text: zh ? '已为你准备好切换到「浅色主题」，点击下方按钮即可生效。' : 'Ready to switch to Light theme. Click Apply below to take effect.',
      actions: [{ kind: 'set_theme', mode: 'light' }],
    };
  }
  if (/(跟随系统|自动主题|follow\s*system|system\s*theme)/i.test(q) && /(主题|外观|theme|mode)/i.test(q)) {
    return {
      matched: true,
      text: zh ? '可以把主题设为「跟随系统」，点击下方按钮即可应用。' : 'You can set the theme to Follow system using the button below.',
      actions: [{ kind: 'set_theme', mode: 'system' }],
    };
  }

  // 3. Language switching
  if (/(英文|english)/i.test(q) && /(语言|切|换|改|变|设置|switch|language|change|set)/i.test(q)) {
    return {
      matched: true,
      text: zh ? '点击下方操作卡即可把界面语言切换为 English（也可在 设置 → 外观 → 语言 调整）。' : 'Click below to switch the interface language to English (or adjust in Settings → Appearance → Language).',
      actions: [{ kind: 'set_language', lang: 'en' }],
    };
  }
  if (/(中文|简体|chinese)/i.test(q) && /(语言|切|换|改|变|设置|switch|language|change|set)/i.test(q)) {
    return {
      matched: true,
      text: zh ? '点击下方操作卡即可把界面语言切换为中文。' : 'Click below to switch the interface language to Chinese.',
      actions: [{ kind: 'set_language', lang: 'zh' }],
    };
  }

  // 4. Font size & UI density
  if (/(字|字体|字号|text\s*size|font)/i.test(q)) {
    const font: FontSizePref = /(特大|最大|xlarge|extra\s*large)/i.test(q) ? 'xlarge'
      : /(大|放大|调大|larger|bigger|increase)/i.test(q) ? 'large'
      : /(小|缩小|调小|smaller|decrease)/i.test(q) ? 'small'
      : 'standard';
    return {
      matched: true,
      text: zh
        ? '可以通过下方操作卡直接调整应用字体大小，或进入「设置 → 外观」微调字体与界面密度。'
        : 'Use the card below to update the text size immediately, or open Settings → Appearance for fine-tuning.',
      actions: [{ kind: 'set_font_scale', font }, { kind: 'navigate', target: 'settings_appearance' }],
    };
  }
  if (/(紧凑|宽松|密度|间距|density|compact|comfortable)/i.test(q)) {
    const density: DensityPref = /(更紧凑|最紧凑|denser)/i.test(q) ? 'denser'
      : /(紧凑|compact)/i.test(q) ? 'compact'
      : /(宽松|comfortable)/i.test(q) ? 'comfortable'
      : 'standard';
    return {
      matched: true,
      text: zh ? '点击下方按钮即可调整界面密度。' : 'Click below to update interface density.',
      actions: [{ kind: 'set_density', density }],
    };
  }

  // 5. Model display toggle
  if (/(隐藏模型|关闭模型显示|hide\s*model)/i.test(q)) {
    return {
      matched: true,
      text: zh ? '点击下方按钮可立即关闭「模型显示」，隐藏界面中的模型名称与服务商标识。' : 'Click below to turn off Show model info and hide model/provider labels.',
      actions: [{ kind: 'set_model_display', show: false }],
    };
  }
  if (/(显示模型|开启模型显示|show\s*model)/i.test(q)) {
    return {
      matched: true,
      text: zh ? '点击下方按钮可开启「模型显示」。' : 'Click below to turn on Show model info.',
      actions: [{ kind: 'set_model_display', show: true }],
    };
  }

  // 6. Core ANet how-to guides + navigation shortcuts
  if (/(创建节点|添加节点|新建节点|连接节点|第一个节点|create\s*node|add\s*node|first\s*node|agent\s*node)/i.test(q)) {
    return {
      matched: true,
      text: zh
        ? '创建/连接 Agent 节点步骤：\n1. 桌面端可在登录页直接点「启动本地工作区」，或登录已有 Hub；\n2. 登录后打开「快速创建节点」向导，选择 Runtime（如 Claude Code / Codex / Gemini / OpenCode / Grok / agy）并指定工作目录；\n3. 也可先在「Hub 模型商配置」配好模型 API，再分配给节点使用。'
        : 'To create & connect an Agent node:\n1. Start a Local Workspace on desktop or sign in to a Hub.\n2. Open the Create Node wizard, pick a runtime (Claude Code, Codex, Gemini, OpenCode, Grok, agy, etc.) and workspace directory.\n3. Optionally configure Hub model providers first so nodes can reuse them.',
      actions: [
        { kind: 'navigate', target: 'quick_create' },
        { kind: 'navigate', target: 'providers' },
      ],
    };
  }
  if (/(模型商|provider|api\s*key|密钥|配置模型)/i.test(q)) {
    return {
      matched: true,
      text: zh
        ? '配置模型分为两处：\n• 个人 AI 助手悬浮窗：点击本窗口右上角齿轮图标即可填写自己的 OpenAI / DeepSeek / MiniMax / Anthropic 或本地 Ollama API；\n• 网络节点共用模型商：登录后可打开「Hub 模型商配置」统一管理。'
        : 'Model APIs can be configured in two places:\n• This AI Assistant window: tap the gear icon at the top-right to set your own OpenAI / DeepSeek / MiniMax / Anthropic / Ollama API.\n• Shared Hub providers for Agent nodes: open Hub Model Providers after signing in.',
      actions: [{ kind: 'navigate', target: 'providers' }],
    };
  }
  if (/(定时任务|cron|schedule)/i.test(q)) {
    return {
      matched: true,
      text: zh
        ? '在「定时任务」页面可以创建周期性 Cron 任务或一次性定时提醒，并查看每次触发的执行记录与日志。'
        : 'In Scheduled Tasks, you can create recurring cron jobs or one-shot schedules and inspect run history and logs.',
      actions: [{ kind: 'navigate', target: 'schedules' }],
    };
  }
  if (/(组织|部门|总目标|org\s*goal|department)/i.test(q)) {
    return {
      matched: true,
      text: zh
        ? '在「组织架构」页左侧点击「整个组织（全部）」即可直接查看和编辑全网总目标（含一句话目标与详细 Markdown 纲领），点选具体部门则可管理该部门目标与下属 Agent。'
        : 'In Organization, select "Whole organization (All)" at the top of the sidebar to view/edit the org-wide root goal, or pick any department to manage its goal and agents.',
      actions: [{ kind: 'navigate', target: 'org' }],
    };
  }
  if (/(token|用量|排名|消耗|usage)/i.test(q)) {
    return {
      matched: true,
      text: zh
        ? '在「Token 用量排名」页可按近 24 小时 / 7 天 / 30 天查看节点排行、团队排行与组织排行，展开单行即可查看输入/输出/缓存明细与各模型消耗。'
        : 'Open Token Usage to view 24h / 7d / 30d rankings by Node, Team, or Organization, and expand any node for input/output/cache and per-model breakdowns.',
      actions: [{ kind: 'navigate', target: 'usage' }],
    };
  }
  if (/(快捷键|shortcut|hotkey)/i.test(q)) {
    return {
      matched: true,
      text: zh
        ? '可在「设置 → 快捷键」查看并自定义全部桌面快捷键（如快速切换账号、搜索会话、打开设置等）。'
        : 'View and customize all desktop keyboard shortcuts in Settings → Shortcuts.',
      actions: [{ kind: 'navigate', target: 'settings_shortcuts' }],
    };
  }
  if (/(账号|退出|切换账号|account|sign\s*out|switch\s*account)/i.test(q)) {
    return {
      matched: true,
      text: zh
        ? '在「设置 → 账号」可以添加/切换多个 Hub 账号；「退出账号」会清除登录凭据但保留账号记录和本地历史，「移除当前账号」则会彻底删除该账号本地数据。'
        : 'Manage multiple Hub accounts in Settings → Account. "Sign out" clears credentials while keeping local records; "Remove account" deletes local data.',
      actions: [{ kind: 'navigate', target: 'settings_account' }],
    };
  }

  // Fallback when API is NOT configured
  if (!hasApiConfigured) {
    return {
      matched: false,
      text: zh
        ? '当前尚未配置个人模型 API。你可以先直接问我 ANet 常见问题或配置指令（如「切深色主题」「改英文」「调大字体」「怎么创建节点」「Token 排名在哪」），也可以点右上角齿轮配置自己的 OpenAI / DeepSeek / MiniMax / Anthropic / Ollama API，即可解锁完整自由对话。'
        : 'No personal model API is configured yet. You can ask common ANet questions or config commands right away (e.g. "Switch to dark theme", "Create my first node", "Larger text"), or tap the gear icon to configure your own OpenAI / DeepSeek / MiniMax / Anthropic / Ollama API for full LLM chat.',
      actions: [],
    };
  }

  return { matched: false, text: '', actions: [] };
}

export function defaultAssistantOrbPosition(bounds: FloatingPillBounds): FloatingPillPosition {
  const rect = pillPlayableRect({ ...bounds, pillWidth: ASSISTANT_ORB_SIZE, pillHeight: ASSISTANT_ORB_SIZE });
  return {
    x: rect.maxX,
    y: Math.max(rect.minY, rect.maxY - 24),
    side: 'right',
  };
}

export interface AssistantPanelRect {
  left: number;
  top: number;
  width: number;
  height: number;
  compact: boolean;
}

export function assistantPanelRect(bounds: FloatingPillBounds, orbPos: FloatingPillPosition): AssistantPanelRect {
  const leftInset = Math.max(0, bounds.leftInset ?? 0);
  const rightInset = Math.max(0, bounds.rightInset ?? 0);
  const topInset = Math.max(0, bounds.topInset);
  const bottomInset = Math.max(0, bounds.bottomInset);
  const margin = 12;
  const availW = Math.max(260, bounds.width - leftInset - rightInset - margin * 2);
  const availH = Math.max(300, bounds.height - topInset - bottomInset - margin * 2);
  const compact = bounds.width < 640;

  if (compact) {
    const width = availW;
    const height = Math.min(Math.round(availH * 0.78), 580);
    return {
      left: leftInset + margin,
      top: Math.max(topInset + margin, bounds.height - bottomInset - margin - height),
      width,
      height,
      compact: true,
    };
  }

  const width = Math.min(392, availW);
  const height = Math.min(560, Math.max(380, availH - 24));
  const minLeft = leftInset + margin;
  const maxLeft = Math.max(minLeft, bounds.width - rightInset - margin - width);
  const desiredLeft = orbPos.side === 'left' ? minLeft : maxLeft;
  const minTop = topInset + margin;
  const maxTop = Math.max(minTop, bounds.height - bottomInset - margin - height);
  const desiredTop = Math.min(Math.max(orbPos.y + ASSISTANT_ORB_SIZE - height, minTop), maxTop);

  return {
    left: Math.min(Math.max(desiredLeft, minLeft), maxLeft),
    top: desiredTop,
    width,
    height,
    compact: false,
  };
}
