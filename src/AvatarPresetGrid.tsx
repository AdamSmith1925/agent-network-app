import { Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { POOL_FILENAMES } from './lib/avatar-resolve';
import { sourceForFile } from './lib/avatars';
import { colors, onThemeChange, avatarRadius, radius, spacing } from './theme';
import { t } from './i18n';
import './i18n-user-avatar';

export default function AvatarPresetGrid({ activePoolFile, disabled, apply, prefix }: {
  activePoolFile: string | null; disabled: boolean; apply: (path: string) => void; prefix: string;
}) {
  // 20 个预设：宽屏 10 个一行 × 2，窄屏 5 个一行 × 4，最后一行不剩零头。
  const perRow = useWindowDimensions().width >= 600 ? 10 : 5;
  return (
    <View style={[styles.presetGrid, { maxWidth: perRow * PRESET_TILE + (perRow - 1) * spacing.sm }]}>
      {POOL_FILENAMES.map((file, i) => {
        const selected = activePoolFile === file;
        return <Pressable
          key={file}
          accessibilityRole="button"
          accessibilityLabel={t('userAvatar.pick', { n: i + 1 })}
          accessibilityState={{ selected, disabled }}
          testID={`${prefix}-pick-${i + 1}`}
          disabled={disabled}
          onPress={() => apply(`/avatars/${file}`)}
          style={({ pressed, hovered }: any) => [
            styles.presetTile,
            selected && styles.presetTileSelected,
            disabled && styles.dim,
            (pressed || hovered) && !disabled && !selected && styles.presetTileHover,
          ]}
        >
          <Image source={sourceForFile(file)!} style={styles.presetImg} />
        </Pressable>;
      })}
    </View>
  );
}

const PRESET_TILE = 46;
const makeStyles = () => StyleSheet.create({
  dim: { opacity: 0.48 },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignSelf: 'center',
    gap: spacing.sm,
  },
  presetTile: {
    width: PRESET_TILE,
    height: PRESET_TILE,
    borderRadius: radius.pill,
    backgroundColor: colors.subtleFill,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  presetTileSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.tonalBg,
  },
  presetTileHover: {
    borderColor: colors.border,
  },
  presetImg: {
    width: 40,
    height: 40,
    borderRadius: avatarRadius(40),
  },
});
let styles = makeStyles();
onThemeChange(() => { styles = makeStyles(); });
