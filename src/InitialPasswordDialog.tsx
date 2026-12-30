import { useState } from 'react';
import { Pressable, View } from 'react-native';
import DialogFrame from './DialogFrame';
import { Text } from './ui-text';
import { colors } from './theme';
import { buttonStyle, buttonTextStyle } from './elevation';
import { useTranslation } from './i18n-react';
import './i18n-onboarding-cloud';

export default function InitialPasswordDialog({ hubUrl, username, password, onClose }: {
  hubUrl: string;
  username?: string;
  password: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copyPassword() {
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
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'flex-end' }}>
          <Pressable accessibilityRole="button" style={buttonStyle('secondary')} onPress={copyPassword}>
            <Text style={buttonTextStyle('secondary')}>{copyState === 'copied' ? t('onboarding.local.copied') : t('onboarding.local.copy')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={buttonStyle('primary')} onPress={onClose}>
            <Text style={buttonTextStyle('primary')}>{t('onboarding.local.saved')}</Text>
          </Pressable>
        </View>
      }>
      <View style={{ gap: 10 }}>
        <Text accessibilityRole="alert" style={{ color: colors.text, fontWeight: '600' }}>{t('onboarding.local.once')}</Text>
        <Text style={{ color: colors.textSecondary }}>{t('onboarding.local.hub')}</Text>
        <Text selectable testID="initial-password-hub" style={{ color: colors.text }}>{hubUrl}</Text>
        {username ? <>
          <Text style={{ color: colors.textSecondary }}>{t('onboarding.local.username')}</Text>
          <Text selectable style={{ color: colors.text }}>{username}</Text>
        </> : null}
        <Text style={{ color: colors.textSecondary }}>{t('onboarding.local.password')}</Text>
        <Text selectable testID="initial-password-value" style={{ color: colors.text, fontFamily: 'monospace', fontSize: 16 }}>{password}</Text>
        {copyState === 'failed' ? <Text accessibilityRole="alert" style={{ color: colors.text }}>{t('onboarding.local.copyFailed')}</Text> : null}
      </View>
    </DialogFrame>
  );
}
