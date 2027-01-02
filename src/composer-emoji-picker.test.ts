// 输入框下方表情选择器纯逻辑与接线测试。run: bun src/composer-emoji-picker.test.ts
import { readFileSync } from 'node:fs';
import {
  clampEmojiPopover,
  EMOJI_CATEGORIES,
  EMOJI_POPOVER_MAX_HEIGHT,
  EMOJI_POPOVER_WIDTH,
  emojiCategoryOrder,
  emojisForCategory,
  insertEmojiAtSelection,
  loadRecentEmojis,
  RECENT_EMOJI_LIMIT,
  RECENT_EMOJI_STORAGE_KEY,
  recordRecentEmoji,
  saveRecentEmojis,
} from './composer-emoji-model';
import { setLanguagePreference, t as translate } from './i18n';
import './i18n-chat';

let p = 0, t = 0;
const ck = (name: string, ok: boolean, extra = '') => {
  t++;
  if (ok) p++;
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !extra ? '' : ` (${extra})`}`);
};

// ── 分类与表情目录 ──────────────────────────────────────────────────────
ck('has 4 built-in emoji categories with rich non-empty items',
  EMOJI_CATEGORIES.length === 4
  && EMOJI_CATEGORIES.every(cat => cat.emojis.length >= 24 && cat.emojis.every(e => e.trim().length > 0)));

ck('emojiCategoryOrder hides recent when empty and prepends recent when non-empty',
  JSON.stringify(emojiCategoryOrder([])) === JSON.stringify(['smileys', 'gestures', 'work', 'symbols'])
  && JSON.stringify(emojiCategoryOrder(['🚀'])) === JSON.stringify(['recent', 'smileys', 'gestures', 'work', 'symbols']));

ck('emojisForCategory returns recent list or matching category list',
  JSON.stringify(emojisForCategory('recent', ['🔥', '👍'])) === JSON.stringify(['🔥', '👍'])
  && emojisForCategory('work', []).includes('🚀')
  && emojisForCategory('smileys', []).includes('😀'));

// ── 最近使用 MRU 与持久化 ────────────────────────────────────────────────
ck('recordRecentEmoji prepends, deduplicates, ignores blank, and respects limit', (() => {
  const step1 = recordRecentEmoji(['👍', '🚀'], '🔥');
  const step2 = recordRecentEmoji(step1, '🚀');
  const step3 = recordRecentEmoji(step2, '   ');
  const capped = recordRecentEmoji(Array.from({ length: 20 }, (_, i) => `e${i}`), '🌟', RECENT_EMOJI_LIMIT);
  return JSON.stringify(step1) === JSON.stringify(['🔥', '👍', '🚀'])
    && JSON.stringify(step2) === JSON.stringify(['🚀', '🔥', '👍'])
    && JSON.stringify(step3) === JSON.stringify(step2)
    && capped.length === RECENT_EMOJI_LIMIT
    && capped[0] === '🌟';
})());

ck('loadRecentEmojis / saveRecentEmojis round-trip and tolerate corrupt storage', (() => {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
  };
  saveRecentEmojis(['😀', '🚀'], storage);
  const loaded = loadRecentEmojis(storage);
  mem.set(RECENT_EMOJI_STORAGE_KEY, '{broken');
  const corrupt = loadRecentEmojis(storage);
  return JSON.stringify(loaded) === JSON.stringify(['😀', '🚀'])
    && corrupt.length === 0
    && loadRecentEmojis(null).length === 0;
})());

// ── 光标插入（不劈开既有 emoji 代理对） ──────────────────────────────────
ck('insertEmojiAtSelection appends when selection is null', (() => {
  const r = insertEmojiAtSelection('你好', '😊', null);
  return r.value === '你好😊' && r.cursor === '你好😊'.length;
})());

ck('insertEmojiAtSelection inserts in middle without extra spaces', (() => {
  const r = insertEmojiAtSelection('hello world', '🚀', { start: 5, end: 5 });
  return r.value === 'hello🚀 world' && r.cursor === 5 + '🚀'.length;
})());

ck('insertEmojiAtSelection replaces selected text', (() => {
  const r = insertEmojiAtSelection('hello world', '🎉', { start: 6, end: 11 });
  return r.value === 'hello 🎉' && r.cursor === 6 + '🎉'.length;
})());

ck('repeated picks leave the caret between the emojis and the original suffix', (() => {
  const first = insertEmojiAtSelection('A选区B', '👍', { start: 1, end: 3 });
  const next = insertEmojiAtSelection(first.value, '👍', { start: first.cursor, end: first.cursor });
  return next.value === 'A👍👍B' && next.cursor === 'A👍👍'.length;
})());

ck('insertEmojiAtSelection never splits an existing surrogate pair', (() => {
  const base = '😀a';
  const r = insertEmojiAtSelection(base, '👍', { start: 1, end: 1 });
  return r.value === '😀👍a' && r.cursor === '😀👍'.length;
})());

// ── 桌面弹窗定位夹紧 ────────────────────────────────────────────────────
ck('clampEmojiPopover clamps inside viewport and safe areas', (() => {
  const normal = clampEmojiPopover({ triggerLeft: 40, triggerBottom: 60, windowWidth: 1280, windowHeight: 800 });
  const rightEdge = clampEmojiPopover({ triggerLeft: 1200, triggerBottom: 60, windowWidth: 1280, windowHeight: 800 });
  const narrow = clampEmojiPopover({ triggerLeft: 20, triggerBottom: 60, windowWidth: 320, windowHeight: 500 });
  return normal.left === 40
    && normal.bottom === 68
    && normal.width === EMOJI_POPOVER_WIDTH
    && normal.maxHeight <= EMOJI_POPOVER_MAX_HEIGHT
    && rightEdge.left + rightEdge.width <= 1280 - 12
    && narrow.left >= 12
    && narrow.left + narrow.width <= 320 - 12;
})());

// ── 多语言文案 ──────────────────────────────────────────────────────────
const emojiKeys = [
  'chat.emoji.open',
  'chat.emoji.title',
  'chat.emoji.close',
  'chat.emoji.cat.recent',
  'chat.emoji.cat.smileys',
  'chat.emoji.cat.gestures',
  'chat.emoji.cat.work',
  'chat.emoji.cat.symbols',
];
setLanguagePreference('zh');
const zhVals = emojiKeys.map(k => translate(k));
setLanguagePreference('en');
const enVals = emojiKeys.map(k => translate(k));
setLanguagePreference('zh');
ck('all chat.emoji.* i18n keys exist in zh and en',
  zhVals.every((v, i) => v !== emojiKeys[i] && v.trim().length > 0)
  && enVals.every((v, i) => v !== emojiKeys[i] && v.trim().length > 0 && !/[\u4e00-\u9fff]/.test(v)));

// ── 源码接线契约 ────────────────────────────────────────────────────────
const chatSrc = readFileSync(new URL('./ChatScreen.tsx', import.meta.url), 'utf8');
const dmSrc = readFileSync(new URL('./DmChatScreen.tsx', import.meta.url), 'utf8');
const pickerSrc = readFileSync(new URL('./ComposerEmojiPicker.tsx', import.meta.url), 'utf8');

ck('ChatScreen renders emoji button beside desktop plus and wires ComposerEmojiPicker',
  chatSrc.includes('testID="composer-desktop-emoji"')
  && chatSrc.includes('name="happy-outline"')
  && chatSrc.includes('<ComposerEmojiPicker')
  && chatSrc.includes('insertEmojiAtSelection(')
  && chatSrc.indexOf('testID="composer-desktop-plus"') < chatSrc.indexOf('testID="composer-desktop-emoji"'));

ck('DmChatScreen renders emoji button beside desktop plus and wires ComposerEmojiPicker',
  dmSrc.includes('testID="dm-desktop-emoji"')
  && dmSrc.includes('name="happy-outline"')
  && dmSrc.includes('<ComposerEmojiPicker')
  && dmSrc.includes('insertEmojiAtSelection(')
  && dmSrc.indexOf('testID="dm-desktop-plus"') < dmSrc.indexOf('testID="dm-desktop-emoji"'));

ck('ComposerEmojiPicker uses zero TextInput, safe-area padding, and Esc close',
  !/<TextInput\b/.test(pickerSrc)
  && pickerSrc.includes("useModalSafePadding('fullScreen')")
  && pickerSrc.includes("event.key !== 'Escape'")
  && pickerSrc.includes('testID="composer-emoji-picker"'));

console.log(`\n${p}/${t} passed`);
process.exit(p === t ? 0 : 1);
