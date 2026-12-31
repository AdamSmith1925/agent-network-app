// Cross-platform LLM request runner for the floating AI Assistant using the user's self-configured API.
// Reuses guided-model-transport (Tauri providerFetch on desktop, fetch on mobile/web) with strict credential guards.
import { requestModel } from './guided-model-transport';
import { containsCredential } from './guided-setup';
import {
  buildAssistantChatRequest,
  extractAssistantModelText,
  parseAssistantReply,
  type AiAssistantApiConfig,
  type AssistantAction,
  type AssistantChatTurn,
  type AssistantContextInfo,
} from './ai-assistant-model';

export type AssistantApiErrorCode = 'invalid_input' | 'credentials' | 'unavailable' | 'bad_response' | 'aborted';

export class AssistantApiError extends Error {
  readonly code: AssistantApiErrorCode;
  constructor(code: AssistantApiErrorCode) {
    super(code);
    this.code = code;
  }
}

export async function askAiAssistant(params: {
  config: AiAssistantApiConfig;
  history: readonly AssistantChatTurn[];
  userMessage: string;
  lang: 'zh' | 'en';
  context: AssistantContextInfo;
  signal: AbortSignal;
}): Promise<{ text: string; actions: AssistantAction[] }> {
  const { config, history, userMessage, lang, context, signal } = params;
  if (signal.aborted) throw new AssistantApiError('aborted');
  if (!userMessage.trim() || containsCredential(userMessage, config.apiKey)) {
    throw new AssistantApiError('invalid_input');
  }
  const { url, headers, body } = buildAssistantChatRequest(config, history, userMessage, lang, context);
  let response: Response | null = null;
  try {
    response = await requestModel(url, headers, body, signal);
  } catch {
    if (signal.aborted) throw new AssistantApiError('aborted');
    throw new AssistantApiError('unavailable');
  }
  if (signal.aborted) throw new AssistantApiError('aborted');
  if (!response?.ok || response.redirected || Number(response.headers.get('Content-Length')) > 512_000) {
    throw new AssistantApiError([401, 403].includes(response?.status ?? 0) ? 'credentials' : 'unavailable');
  }
  const json = await response.json().catch(() => null);
  const rawText = extractAssistantModelText(json, config.protocol);
  if (signal.aborted) throw new AssistantApiError('aborted');
  if (!rawText || containsCredential(rawText, config.apiKey)) {
    throw new AssistantApiError('bad_response');
  }
  const parsed = parseAssistantReply(rawText);
  if (!parsed.text && !parsed.actions.length) {
    throw new AssistantApiError('bad_response');
  }
  return parsed;
}
