import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, PanResponder, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from './icons';
import { Text } from './ui-text';
import { useTranslation } from './i18n-react';
import { useModalSafePadding } from './safe-area-runtime';
import type { PickedImage } from './attach';
import { colors, onThemeChange, radius } from './theme';
import { evaluateImageEditGuard } from './image-editor-limits';

export interface AlbumControls {
  index: number;
  count: number;
  original: boolean;
  sendCount: number;
  withDraft: boolean;
  move: (by: number) => void;
  toggleOriginal: () => void;
  edit: () => void;
  send: () => void;
}

// The editor owns metadata checks and any bounded preview copy. Only mount
// the current image, even if all nine selected photos are large.
export default function AlbumPreview({ controls, uri, error, notice, back }: {
  controls: AlbumControls;
  uri: string | null;
  error: string | null;
  notice: string | null;
  back: () => void;
}) {
  const { t } = useTranslation();
  const s = useAlbumStyles();
  const safe = useModalSafePadding('fullScreen');
  const { index, count, original, withDraft, move, edit, send, toggleOriginal } = controls;
  const [failed, setFailed] = useState(false);
  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) >= 40) move(g.dx < 0 ? 1 : -1);
    },
  }), [move]);
  const message = error || (failed ? t('annotator.loadFailed') : null);
  const ready = !!uri && !message;
  return (
    <View testID="album-preview" style={[s.root, { paddingTop: safe.paddingTop, paddingBottom: safe.paddingBottom,
      paddingLeft: safe.paddingLeft, paddingRight: safe.paddingRight }]}>
      <View style={s.row}>
        <Pressable testID="album-back" onPress={back} style={s.icon} accessibilityRole="button" accessibilityLabel={t('chat.back')}>
          <Ionicons name="chevron-back" color="white" size={26} />
        </Pressable>
        <Text testID="album-position" style={s.title}>{index + 1} / {count}</Text>
        <View style={s.icon} />
      </View>
      <View style={s.stage} testID="album-stage" {...swipe.panHandlers}>
        {message ? <Text style={s.note}>{message}</Text> : uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="contain" resizeMethod="resize"
            onError={() => setFailed(true)} />
        ) : <ActivityIndicator color="#fff" />}
        {([-1, 1] as const).map(by => index + by >= 0 && index + by < count && (
          <Pressable key={by} testID={by < 0 ? 'album-prev' : 'album-next'}
            style={[s.icon, s.arrow, by < 0 ? { left: 6 } : { right: 6 }]}
            accessibilityRole="button" accessibilityLabel={t(by < 0 ? 'album.previous' : 'album.next')}
            onPress={() => move(by)}>
            <Ionicons name={by < 0 ? 'chevron-back' : 'chevron-forward'} size={22} color="white" />
          </Pressable>
        ))}
      </View>
      {!!notice && <Text style={s.note}>{notice}</Text>}
      {withDraft && <Text style={s.note}>{t('album.includesDraft')}</Text>}
      <View style={s.row}>
        <Pressable testID="album-edit" style={s.action} onPress={edit} disabled={!ready} accessibilityRole="button">
          <Text style={[s.title, !ready && s.dim]}>{t('annotator.editShort')}</Text>
        </Pressable>
        <Pressable testID="album-original" style={s.action} onPress={toggleOriginal}
          accessibilityRole="checkbox" aria-checked={original} accessibilityState={{ checked: original }} accessibilityLabel={t('chat.original')}>
          <Ionicons name={original ? 'checkmark-circle' : 'ellipse-outline'} color="white" size={19} />
          <Text style={s.title}>{t('chat.original')}</Text>
        </Pressable>
        <Pressable testID="album-send" style={[s.action, s.send, s.accent, !ready && s.dim]}
          accessibilityRole="button" disabled={!ready} onPress={send}>
          <Text style={[s.title, s.onAccent]}>{t('album.send', { count: controls.sendCount })}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function useAlbumStyles() {
  const [version, refresh] = useState(0);
  useEffect(() => onThemeChange(() => refresh(n => n + 1)), []);
  return useMemo(makeAlbumStyles, [version]);
}

const makeAlbumStyles = () => StyleSheet.create({
  accent: { backgroundColor: colors.accent },
  onAccent: { color: colors.onAccent },
  root: { flex: 1, backgroundColor: '#101114' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 8 },
  stage: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '600', color: '#fff' },
  note: { textAlign: 'center', color: '#dfdfe4', fontSize: 13, margin: 10 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  arrow: { position: 'absolute', backgroundColor: 'rgba(30,30,30,0.6)', borderRadius: radius.pill },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 44, paddingHorizontal: 10 },
  send: { borderRadius: radius.control, paddingHorizontal: 16 },
  dim: { opacity: 0.45 },
});

export interface SelectionControls {
  count: number;
  photo: (index: number) => PickedImage;
  preview: (index: number) => void;
  confirm: () => void;
}

export function AlbumSelection({ selection, back }: { selection: SelectionControls; back: () => void }) {
  const { t } = useTranslation();
  const s = useAlbumStyles();
  const safe = useModalSafePadding('fullScreen');
  const { count, photo, preview, confirm } = selection;
  return (
    <View style={[s.root, safe]} testID="album-selection">
      <View style={s.row}>
        <Pressable testID="album-cancel" style={s.action} accessibilityRole="button" onPress={back}>
          <Text style={s.title}>{t('chat.cancel')}</Text>
        </Pressable>
        <Text style={s.title}>{t('album.selected', { count })}</Text>
      </View>
      <ScrollView contentContainerStyle={grid.list}>
        {Array.from({ length: count }, (_, index) => {
          const item = photo(index);
          const small = !!item.width && !!item.height && evaluateImageEditGuard(item).kind === 'ok';
          return (
            <Pressable key={index} style={grid.cell} onPress={() => preview(index)}
              accessibilityRole="button" accessibilityLabel={t('album.view', { index: index + 1 })}
              testID={`album-tile-${index}`}>
              {small ? <Image source={{ uri: item.uri }} style={StyleSheet.absoluteFill} resizeMode="cover"
                resizeMethod="resize" /> : <Ionicons name="image-outline" size={32} color="#fff" />}
              <View style={[grid.badge, s.accent]}>
                <Text style={[s.title, s.onAccent]}>{index + 1}</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      <Text style={s.note}>{t('album.guidance')}</Text>
      <View style={s.row}>
        <Pressable testID="album-open" style={s.action} accessibilityRole="button" onPress={() => preview(0)}>
          <Text style={s.title}>{t('album.preview', { count })}</Text>
        </Pressable>
        <Pressable testID="album-confirm" style={[s.action, s.send, s.accent]}
          accessibilityRole="button" onPress={confirm}>
          <Text style={[s.title, s.onAccent]}>{t('album.confirm')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const grid = StyleSheet.create({
  list: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 10, gap: 6 },
  cell: { width: '32%', aspectRatio: 1, borderRadius: radius.item, overflow: 'hidden', backgroundColor: '#25272e', alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 6, right: 6, minWidth: 24, height: 24, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
