// 输入框表情选择器纯逻辑（无 RN 依赖，可直接单测）。
import { clampSelection, type TextSelection } from './voice-insert-model';

export type EmojiCategoryId = 'recent' | 'smileys' | 'gestures' | 'work' | 'symbols';

export interface EmojiCategory {
  readonly id: Exclude<EmojiCategoryId, 'recent'>;
  /** Ionicons 图标名 */
  readonly icon: string;
  readonly emojis: readonly string[];
}

export const RECENT_EMOJI_LIMIT = 16;
export const RECENT_EMOJI_STORAGE_KEY = 'anet.composer.recentEmoji.v1';

export const EMOJI_CATEGORIES: readonly EmojiCategory[] = [
  {
    id: 'smileys',
    icon: 'happy-outline',
    emojis: [
      '😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣',
      '😊', '😇', '🙂', '🙃', '😉', '😌', '😍', '🥰',
      '😘', '😋', '😛', '😝', '😜', '🤪', '🤨', '🧐',
      '🤓', '😎', '🤩', '🥳', '😏', '😒', '😞', '😔',
      '😟', '😕', '🙁', '😣', '😖', '😫', '😩', '🥺',
      '😢', '😭', '😤', '😠', '😡', '🤯', '😳', '🥵',
      '🥶', '😱', '😨', '🤔', '🤫', '🤭', '🫡', '🫠',
      '🤐', '😶', '😴', '🤤', '😬', '😮', '😲', '🤗',
    ],
  },
  {
    id: 'gestures',
    icon: 'thumbs-up-outline',
    emojis: [
      '👍', '👎', '👌', '🤌', '✌️', '🤞', '🤟', '🤘',
      '🤙', '👋', '🤚', '🖐️', '✋', '👏', '🙌', '🫶',
      '👐', '🤲', '🤝', '🙏', '✍️', '💪', '👀', '🧠',
      '👉', '👈', '👆', '👇', '☝️', '👊', '✊', '🎉',
    ],
  },
  {
    id: 'work',
    icon: 'rocket-outline',
    emojis: [
      '🚀', '🔥', '✨', '🎯', '💡', '📌', '✅', '❌',
      '⚠️', '⏳', '🛠️', '🐛', '🧪', '📦', '📝', '📋',
      '📊', '📈', '📉', '🔒', '🔑', '💬', '📣', '🤖',
      '💻', '⚡', '🔍', '🧭', '🗂️', '📎', '🔗', '🏁',
    ],
  },
  {
    id: 'symbols',
    icon: 'heart-outline',
    emojis: [
      '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍',
      '💯', '💢', '💥', '💫', '💦', '💤', '🌟', '⭐',
      '🌈', '☀️', '🌙', '☕', '🍵', '🎂', '🎁', '🏆',
      '🥇', '🔔', '🔕', '🎵', '🎶', '💐', '🍀', '🕊️',
    ],
  },
];

export const EMOJI_CATEGORY_ICON: Record<EmojiCategoryId, string> = {
  recent: 'time-outline',
  smileys: 'happy-outline',
  gestures: 'thumbs-up-outline',
  work: 'rocket-outline',
  symbols: 'heart-outline',
};

/** 展示哪些分类 tab：有最近使用时把「最近」放在第一位，否则从「表情」开始。 */
export function emojiCategoryOrder(recent: readonly string[]): EmojiCategoryId[] {
  const base = EMOJI_CATEGORIES.map(c => c.id);
  return recent.length > 0 ? ['recent', ...base] : base;
}

/** 当前分类下要展示的表情列表。 */
export function emojisForCategory(category: EmojiCategoryId, recent: readonly string[]): readonly string[] {
  if (category === 'recent') return recent;
  return EMOJI_CATEGORIES.find(c => c.id === category)?.emojis ?? EMOJI_CATEGORIES[0].emojis;
}

/** 把刚点选的表情记到最近列表头部（去重、截断）。 */
export function recordRecentEmoji(recent: readonly string[], emoji: string, limit = RECENT_EMOJI_LIMIT): string[] {
  const clean = (emoji || '').trim();
  if (!clean) return [...recent];
  return [clean, ...recent.filter(item => item !== clean)].slice(0, Math.max(1, limit));
}

export function loadRecentEmojis(storage?: { getItem?: (key: string) => string | null } | null): string[] {
  try {
    const raw = storage?.getItem?.(RECENT_EMOJI_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, RECENT_EMOJI_LIMIT);
  } catch {
    return [];
  }
}

export function saveRecentEmojis(recent: readonly string[], storage?: { setItem?: (key: string, value: string) => void } | null): void {
  try {
    storage?.setItem?.(RECENT_EMOJI_STORAGE_KEY, JSON.stringify(recent.slice(0, RECENT_EMOJI_LIMIT)));
  } catch {
    // 隐私模式或无存储环境静默降级
  }
}

/**
 * 把表情插进 draft 当前选区（选中了文字则替换，无选区则追加到末尾），返回新文本与插入后光标位置。
 * 使用 clampSelection 避免劈开既有 UTF-16 代理对（已有 emoji）。
 */
export function insertEmojiAtSelection(
  draft: string,
  emoji: string,
  sel: TextSelection | null | undefined,
): { value: string; cursor: number } {
  const base = draft || '';
  const s = clampSelection(sel, base);
  if (!emoji) return { value: base, cursor: s.end };
  const before = base.slice(0, s.start);
  const after = base.slice(s.end);
  return {
    value: before + emoji + after,
    cursor: before.length + emoji.length,
  };
}

export const EMOJI_POPOVER_WIDTH = 336;
export const EMOJI_POPOVER_MAX_HEIGHT = 360;
export const EMOJI_POPOVER_MARGIN = 12;

/** 计算桌面表情弹窗的定位与最大高度：贴触发按钮上方 8px、不超出视口四边与安全区。 */
export function clampEmojiPopover(opts: {
  triggerLeft?: number | null;
  triggerBottom?: number | null;
  windowWidth: number;
  windowHeight: number;
  safeTop?: number;
  safeBottom?: number;
  safeLeft?: number;
  safeRight?: number;
}): { left: number; bottom: number; maxHeight: number; width: number } {
  const safeTop = opts.safeTop ?? 0;
  const safeBottom = opts.safeBottom ?? 0;
  const safeLeft = opts.safeLeft ?? 0;
  const safeRight = opts.safeRight ?? 0;
  const vw = opts.windowWidth || 1280;
  const vh = opts.windowHeight || 900;
  const minLeft = Math.max(EMOJI_POPOVER_MARGIN, safeLeft + EMOJI_POPOVER_MARGIN);
  const rightMargin = Math.max(EMOJI_POPOVER_MARGIN, safeRight + EMOJI_POPOVER_MARGIN);
  const width = Math.min(EMOJI_POPOVER_WIDTH, Math.max(240, vw - minLeft - rightMargin));
  const maxLeft = Math.max(minLeft, vw - width - rightMargin);
  const left = typeof opts.triggerLeft === 'number'
    ? Math.max(minLeft, Math.min(maxLeft, opts.triggerLeft))
    : minLeft;
  const bottom = Math.max(EMOJI_POPOVER_MARGIN, safeBottom + EMOJI_POPOVER_MARGIN, (opts.triggerBottom ?? 72) + 8);
  const maxHeight = Math.max(180, Math.min(EMOJI_POPOVER_MAX_HEIGHT, vh - bottom - safeTop - EMOJI_POPOVER_MARGIN));
  return { left, bottom, maxHeight, width };
}
