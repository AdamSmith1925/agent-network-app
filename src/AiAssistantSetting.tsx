import { useTranslation } from './i18n-react';
import './i18n-ai-assistant';
import { setAiAssistantEnabled, useAiAssistantEnabled } from './ai-assistant-prefs';
import { SettingsGroup, SettingsSwitchRow } from './settings-kit';

export default function AiAssistantSetting() {
  const { t } = useTranslation();
  const enabled = useAiAssistantEnabled();
  return (
    <SettingsGroup footer={t('aiAssistant.setting.footer')}>
      <SettingsSwitchRow
        testID="settings-ai-assistant-row"
        label={t('aiAssistant.setting.label')}
        subtitle={t(enabled ? 'aiAssistant.setting.on' : 'aiAssistant.setting.off')}
        value={enabled}
        onValueChange={value => { void setAiAssistantEnabled(value); }}
      />
    </SettingsGroup>
  );
}
