// 输入框轻量表情选择器（桌面贴触发按钮上方 Popover / 手机底部 Action Sheet）。
// 0 输入框、不唤起软键盘；桌面 Esc 或点击遮罩关闭；支持「最近使用」与 4 组常用分类。
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { Text } from './ui-text';
import { Ionicons } from './icons';
import { t } from './i18n';
import { colors as appColors, radius } from './theme';
import { elevated } from './elevation';
import { useChatTheme } from './chat-theme';
import { useModalSafePadding } from './safe-area-runtime';
import {
  clampEmojiPopover,
  EMOJI_CATEGORY_ICON,
  emojiCategoryOrder,
  emojisForCategory,
  loadRecentEmojis,
  recordRecentEmoji,
  saveRecentEmojis,
  type EmojiCategoryId,
} from './composer-emoji-model';

type ComposerInput = { focus(): void; setSelectionRange?(start: number, end: number): void };

export function useComposerEmojiPicker(inputRef: RefObject<ComposerInput | null>) {
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const pendingCursor = useRef<number | null>(null);
  const finishEmojiPick = useCallback((cursor: number) => {
    pendingCursor.current = cursor;
    setEmojiPickerOpen(false);
  }, []);

  // RN Web 的 Modal 卸载时会把焦点还给触发按钮。等它清理完、草稿已提交后
  // 再恢复输入框和选区。Esc / 点遮罩取消时保留弹窗原有的焦点行为。
  useEffect(() => {
    const cursor = pendingCursor.current;
    if (emojiPickerOpen || cursor === null) return;
    pendingCursor.current = null;
    const input = inputRef.current;
    input?.focus();
    input?.setSelectionRange?.(cursor, cursor);
  }, [emojiPickerOpen, inputRef]);

  return { emojiPickerOpen, setEmojiPickerOpen, finishEmojiPick };
}

export interface ComposerEmojiPickerProps {
  visible: boolean;
  desktop: boolean;
  safeBottom?: number;
  desktopLeft?: number | null;
  desktopBottom?: number | null;
  onSelect: (emoji: string) => void;
  onClose: () => void;
}

function webStorage(): Storage | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? (globalThis as unknown as { localStorage?: Storage }).localStorage ?? null
      : null;
  } catch {
    return null;
  }
}

export default function ComposerEmojiPicker({
  visible,
  desktop,
  safeBottom = 0,
  desktopLeft = null,
  desktopBottom = null,
  onSelect,
  onClose,
}: ComposerEmojiPickerProps) {
  const { colors } = useChatTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const safe = useModalSafePadding('fullScreen');
  const styles = makeStyles(colors);
  const [recent, setRecent] = useState<string[]>(() => loadRecentEmojis(webStorage()));
  const [activeCategory, setActiveCategory] = useState<EmojiCategoryId>(() => (recent.length > 0 ? 'recent' : 'smileys'));
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const categories = useMemo(() => emojiCategoryOrder(recent), [recent]);
  const resolvedCategory: EmojiCategoryId = categories.includes(activeCategory) ? activeCategory : categories[0];
  const emojis = useMemo(() => emojisForCategory(resolvedCategory, recent), [resolvedCategory, recent]);

  useEffect(() => {
    if (!visible) return;
    if (Platform.OS !== 'web') {
      Keyboard.dismiss();
      return;
    }
    if (typeof document === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [visible]);

  if (!visible) return null;

  const pick = (emoji: string) => {
    setRecent(prev => {
      const next = recordRecentEmoji(prev, emoji);
      saveRecentEmojis(next, webStorage());
      return next;
    });
    onSelect(emoji);
  };

  const content = (
    <>
      <View style={styles.header}>
        <Text style={styles.title} testID="emoji-picker-title">
          {t('chat.emoji.title')}
        </Text>
        <Pressable
          testID="emoji-picker-close"
          accessibilityRole="button"
          accessibilityLabel={t('chat.emoji.close')}
          onPress={() => closeRef.current()}
          style={({ pressed, hovered }: any) => [
            styles.closeButton,
            hovered && { backgroundColor: colors.rowHover },
            pressed && { opacity: 0.7 },
          ]}
        >
          <Ionicons name="close" size={18} color={colors.textSecondary} />
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabsScroll}
        contentContainerStyle={styles.tabsRow}
        testID="emoji-picker-tabs"
        {...(Platform.OS === 'web' ? { role: 'tablist', 'aria-label': t('chat.emoji.title') } as object : {})}
      >
        {categories.map(cat => {
          const selected = cat === resolvedCategory;
          const label = t(`chat.emoji.cat.${cat}`);
          return (
            <Pressable
              key={cat}
              testID={`emoji-tab-${cat}`}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              onPress={() => setActiveCategory(cat)}
              {...(Platform.OS === 'web' ? { role: 'tab', 'aria-selected': selected } as object : {})}
              style={({ pressed, hovered }: any) => [
                styles.tabButton,
                selected && styles.tabButtonActive,
                !selected && hovered && { backgroundColor: colors.rowHover },
                pressed && { opacity: 0.7 },
              ]}
            >
              <Ionicons
                name={EMOJI_CATEGORY_ICON[cat] as any}
                size={16}
                color={selected ? colors.accent : colors.textSecondary}
              />
              <Text
                style={[styles.tabLabel, selected && styles.tabLabelActive]}
                numberOfLines={1}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <ScrollView
        style={desktop ? styles.gridScrollDesktop : { flexGrow: 0, flexShrink: 1, maxHeight: Math.max(180, Math.round(windowHeight * 0.75) - 132 - safeBottom) }}
        contentContainerStyle={styles.gridContent}
        showsVerticalScrollIndicator
        keyboardShouldPersistTaps="handled"
        testID="emoji-picker-grid"
      >
        {emojis.map((emoji, index) => (
          <Pressable
            key={`${resolvedCategory}-${index}-${emoji}`}
            testID={`emoji-item-${index}`}
            accessibilityRole="button"
            accessibilityLabel={emoji}
            onPress={() => pick(emoji)}
            style={({ pressed, hovered }: any) => [
              desktop ? styles.emojiCellDesktop : styles.emojiCellMobile,
              hovered && styles.emojiCellHover,
              pressed && { opacity: 0.65 },
            ]}
          >
            <Text style={desktop ? styles.emojiGlyphDesktop : styles.emojiGlyphMobile}>{emoji}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </>
  );

  if (desktop) {
    const pos = clampEmojiPopover({
      triggerLeft: desktopLeft,
      triggerBottom: desktopBottom,
      windowWidth,
      windowHeight,
      safeTop: safe.paddingTop,
      safeBottom: safe.paddingBottom,
      safeLeft: safe.paddingLeft,
      safeRight: safe.paddingRight,
    });
    return (
      <Modal
        visible
        transparent
        animationType="none"
        onRequestClose={() => closeRef.current()}
      >
        <View style={styles.desktopModalRoot} pointerEvents="box-none">
          <Pressable
            testID="emoji-picker-backdrop"
            accessibilityRole="button"
            accessibilityLabel={t('chat.emoji.close')}
            style={StyleSheet.absoluteFill}
            onPress={() => closeRef.current()}
          />
          <View
            testID="composer-emoji-picker"
            style={[
              styles.desktopPopover,
              {
                left: pos.left,
                bottom: pos.bottom,
                width: pos.width,
                maxHeight: pos.maxHeight,
              },
            ]}
            {...(Platform.OS === 'web' ? {
              role: 'dialog',
              'aria-label': t('chat.emoji.title'),
            } as object : {})}
          >
            {content}
          </View>
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      animationType="none"
      onRequestClose={() => closeRef.current()}
    >
      <View style={styles.mobileModalRoot}>
        <Pressable
          testID="emoji-picker-backdrop"
          accessibilityRole="button"
          accessibilityLabel={t('chat.emoji.close')}
          style={styles.mobileBackdrop}
          onPress={() => closeRef.current()}
        />
        <View
          testID="composer-emoji-picker"
          style={[
            styles.mobileSheet,
            {
              maxHeight: Math.max(240, Math.round(((windowHeight || 844) - safe.paddingTop) * 0.75)),
              paddingBottom: 16 + Math.max(0, safeBottom, safe.paddingBottom),
            },
          ]}
          {...(Platform.OS === 'web' ? {
            role: 'dialog',
            'aria-modal': true,
            'aria-label': t('chat.emoji.title'),
          } as object : {})}
        >
          {content}
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = (colors = appColors) => ({
  desktopModalRoot: {
    flex: 1,
    position: 'relative' as const,
  },
  desktopPopover: {
    position: 'absolute' as const,
    borderRadius: radius.control,
    backgroundColor: colors.floatingBg,
    borderWidth: 1,
    borderColor: colors.floatingBorder === 'transparent' ? colors.border : colors.floatingBorder,
    padding: 10,
    ...elevated('floating'),
  },
  mobileModalRoot: {
    flex: 1,
    justifyContent: 'flex-end' as const,
  },
  mobileBackdrop: {
    position: 'absolute' as const,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.36)',
  },
  mobileSheet: {
    width: '100%' as const,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: colors.floatingBg,
    borderTopWidth: 1,
    borderColor: colors.floatingBorder === 'transparent' ? colors.border : colors.floatingBorder,
    paddingHorizontal: 14,
    paddingTop: 12,
    ...elevated('floating'),
  },
  header: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    minHeight: 34,
    marginBottom: 6,
    paddingLeft: 4,
  },
  title: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600' as const,
    color: colors.text,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: radius.item,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  tabsScroll: {
    flexGrow: 0,
    flexShrink: 0,
    marginBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  tabsRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    paddingBottom: 6,
  },
  tabButton: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radius.item,
  },
  tabButtonActive: {
    backgroundColor: colors.railActiveBg,
  },
  tabLabel: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.textSecondary,
  },
  tabLabelActive: {
    color: colors.accent,
    fontWeight: '600' as const,
  },
  gridScrollDesktop: {
    flexGrow: 0,
    flexShrink: 1,
    maxHeight: 244,
  },
  gridContent: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    gap: 2,
    paddingBottom: 4,
  },
  emojiCellDesktop: {
    width: 38,
    height: 38,
    borderRadius: radius.item,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  emojiCellMobile: {
    width: 44,
    height: 44,
    borderRadius: radius.item,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  emojiCellHover: {
    backgroundColor: colors.rowHover,
  },
  emojiGlyphDesktop: {
    fontSize: 22,
    lineHeight: 26,
  },
  emojiGlyphMobile: {
    fontSize: 26,
    lineHeight: 30,
  },
});
