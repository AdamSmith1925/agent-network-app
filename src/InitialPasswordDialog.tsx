import { useState } from 'react';
import { Pressable, View } from 'react-native';
import DialogFrame from './DialogFrame';
import { Text } from './ui-text';
import { colors, radius, spacing } from './theme';
import { buttonStyle, buttonTextStyle } from './elevation';
import { useTranslation } from './i18n-react';
import './i18n-onboarding-cloud';

export default function InitialPasswordDialog({ addressLabel, username, password, onClose }: {
  addressLabel: string;
  username?: string;
  password: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [copyState, setCopyState] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle');
  async function copyPassword() {
    setCopyState('copying');
    try {
      await navigator.clipboard.writeText(password);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  return (
    <DialogFrame testID="initial-password" trapFocus title={t('onboarding.local.created')}
      closeLabel={t('onboarding.local.close')} onClose={onClose}
      footer={
        <View style={{ gap: spacing.sm }}>
          {copyState === 'failed' && (
            <Text accessibilityRole="alert" style={{ color: colors.failed }}>{t('onboarding.local.copyFailed')}</Text>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, justifyContent: 'flex-end' }}>
            <Pressable accessibilityRole="button" style={buttonStyle('secondary')} disabled={copyState === 'copying'} onPress={copyPassword}>
              <Text accessibilityLiveRegion="polite" style={buttonTextStyle('secondary')}>
                {copyState === 'copied' ? t('onboarding.local.copied') : t('onboarding.local.copy')}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={buttonStyle('primary')} onPress={onClose}>
              <Text style={buttonTextStyle('primary')}>{t('onboarding.local.saved')}</Text>
            </Pressable>
          </View>
        </View>
      }>
      <View style={{ gap: spacing.sm }}>
        <Text accessibilityRole="alert" style={{ color: colors.text, fontWeight: '600' }}>{t('onboarding.local.once')}</Text>
        <Text style={{ color: colors.textSecondary }}>{t('onboarding.local.password')}</Text>
        <Text selectable testID="initial-password-value"
          style={{ color: colors.text, fontFamily: 'monospace', fontSize: 16, padding: spacing.sm, backgroundColor: colors.subtleFill, borderRadius: radius.control }}>
          {password}
        </Text>
        {username ? <>
          <Text style={{ color: colors.textSecondary }}>{t('onboarding.local.username')}</Text>
          <Text selectable style={{ color: colors.text }}>{username}</Text>
        </> : null}
        <Text style={{ color: colors.textSecondary }}>{t('onboarding.local.hub')}</Text>
        <Text selectable testID="initial-password-hub" style={{ color: colors.text }}>{addressLabel}</Text>
        <Text style={{ color: colors.textSecondary }}>{t('onboarding.local.phone')}</Text>
      </View>
    </DialogFrame>
  );
}
