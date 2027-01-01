// #63 (Hub #4768) — Hub 管理员专属「认证与第三方登录配置」及「全站账号治理」分区（桌面 + 手机双端友好，旧 Hub 404/405 平滑降级）。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from './ui-text';
import { Ionicons } from './icons';
import { AppSwitch } from './AppSwitch';
import DialogFrame from './DialogFrame';
import { SettingsGroup } from './settings-kit';
import type { HubConfig } from './api';
import { colors, mixHex, onThemeChange, radius, spacing, type as typeScale, weight } from './theme';
import { useTranslation } from './i18n-react';
import { t as tr } from './i18n';
import './i18n-users';
import type { AuthMe } from './user-admin';
import {
  buildAdminAuthSettingsPatch,
  canDisableAdminUser,
  classifyAdminAuthError,
  fetchAdminAuthSettings,
  fetchAdminUsers,
  filterAdminUsers,
  normalizeAdminUserStatus,
  resetAdminUserPassword,
  revokeAdminUserSessions,
  saveAdminAuthSettings,
  updateAdminUserStatus,
  type AdminAuthSettings,
  type AdminAuthSettingsDraft,
  type AdminUserRecord,
  type AdminUserStatus,
  type FeishuDomain,
  type RegistrationMode,
} from './user-admin-api';

function toDraft(s: AdminAuthSettings): AdminAuthSettingsDraft {
  return {
    registration_mode: s.registration_mode,
    github: { enabled: s.github.enabled, client_id: s.github.client_id, client_secret: '', clear_secret: false, callback_url: s.github.callback_url },
    feishu: { enabled: s.feishu.enabled, app_id: s.feishu.app_id, app_secret: '', clear_secret: false, callback_url: s.feishu.callback_url, domain: s.feishu.domain || 'feishu' },
  };
}

function errorCopy(err: unknown): string {
  const code = classifyAdminAuthError(err);
  if (code === 'error') return (err as Error)?.message || tr('users.auth.err.generic');
  return tr(`users.auth.err.${code}`);
}

export function AdminAuthSettingsSection({ cfg, me, visible, onAvailable }: {
  cfg: HubConfig; me: AuthMe | null; visible: boolean; onAvailable?: (ok: boolean) => void;
}) {
  useTranslation();
  const [, setTick] = useState(0);
  useEffect(() => onThemeChange(() => setTick(v => v + 1)), []);
  const isHubAdmin = me?.user?.role === 'admin';
  const myId = me?.user?.user_id;

  const [settings, setSettings] = useState<AdminAuthSettings | null | undefined>(undefined);
  const [draft, setDraft] = useState<AdminAuthSettingsDraft | null>(null);
  const [users, setUsers] = useState<AdminUserRecord[] | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | AdminUserStatus>('all');
  const [query, setQuery] = useState('');
  const [resetTarget, setResetTarget] = useState<AdminUserRecord | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetErr, setResetErr] = useState('');

  const load = useCallback(() => {
    if (!isHubAdmin) { setSettings(null); setUsers(null); onAvailable?.(false); return; }
    void Promise.all([
      fetchAdminAuthSettings(cfg).catch(() => null),
      fetchAdminUsers(cfg).catch(() => null),
    ]).then(([s, u]) => {
      setSettings(s);
      if (s) setDraft(toDraft(s));
      setUsers(u);
      onAvailable?.(s !== null);
    });
  }, [cfg, isHubAdmin, onAvailable]);

  useEffect(load, [load]);

  const shownUsers = useMemo(() => filterAdminUsers(users ?? [], statusFilter, query), [users, statusFilter, query]);
  const pendingCount = useMemo(() => (users ?? []).filter(u => normalizeAdminUserStatus(u.status) === 'pending').length, [users]);

  if (!isHubAdmin || !settings || !draft || !visible) return null;

  const saveConfig = async () => {
    if (saving) return;
    setSaving(true); setBanner(null);
    try {
      const saved = await saveAdminAuthSettings(cfg, buildAdminAuthSettingsPatch(draft));
      setSettings(saved);
      setDraft(toDraft(saved));
      setBanner({ tone: 'ok', text: tr('users.auth.saved') });
    } catch (e) {
      setBanner({ tone: 'err', text: errorCopy(e) });
    } finally {
      setSaving(false);
    }
  };

  const runUserStatus = async (u: AdminUserRecord, next: 'active' | 'disabled') => {
    if (busyUserId) return;
    setBusyUserId(u.user_id); setBanner(null);
    try {
      await updateAdminUserStatus(cfg, u.user_id, next);
      setBanner({ tone: 'ok', text: tr(next === 'active' ? 'users.gov.activated' : 'users.gov.disabled', { name: u.display_name || u.username }) });
      load();
    } catch (e) {
      setBanner({ tone: 'err', text: errorCopy(e) });
    } finally {
      setBusyUserId(null);
    }
  };

  const runRevoke = async (u: AdminUserRecord) => {
    if (busyUserId) return;
    setBusyUserId(u.user_id); setBanner(null);
    try {
      const r = await revokeAdminUserSessions(cfg, u.user_id);
      setBanner({ tone: 'ok', text: tr('users.gov.revoked', { name: u.display_name || u.username, count: r.revoked }) });
      load();
    } catch (e) {
      setBanner({ tone: 'err', text: errorCopy(e) });
    } finally {
      setBusyUserId(null);
    }
  };

  const submitReset = async () => {
    if (!resetTarget || newPassword.length < 8 || busyUserId) return;
    setBusyUserId(resetTarget.user_id); setResetErr('');
    try {
      await resetAdminUserPassword(cfg, resetTarget.user_id, newPassword);
      const name = resetTarget.display_name || resetTarget.username;
      setResetTarget(null); setNewPassword('');
      setBanner({ tone: 'ok', text: tr('users.gov.passwordReset', { name }) });
      load();
    } catch (e) {
      setResetErr(errorCopy(e));
    } finally {
      setBusyUserId(null);
    }
  };

  const modes: readonly RegistrationMode[] = ['open', 'approval', 'closed'];
  const domains: readonly FeishuDomain[] = ['feishu', 'lark'];
  const filters: readonly ('all' | AdminUserStatus)[] = ['all', 'pending', 'active', 'disabled'];

  return (
    <View style={styles.wrap} testID="admin-auth-governance">
      {banner ? (
        <View style={[styles.banner, banner.tone === 'err' ? styles.bannerErr : styles.bannerOk]} testID="admin-auth-banner">
          <Ionicons name={banner.tone === 'err' ? 'alert-circle-outline' : 'checkmark-circle-outline'} size={16} color={banner.tone === 'err' ? colors.failed : colors.running} />
          <Text style={[styles.bannerText, { color: banner.tone === 'err' ? colors.failed : colors.running }]}>{banner.text}</Text>
        </View>
      ) : null}

      <SettingsGroup title={tr('users.auth.title')} footer={tr('users.auth.secretHint')} separators={false} testID="admin-auth-settings-group">
        <View style={styles.section}>
          <Text style={styles.label}>{tr('users.auth.registrationMode')}</Text>
          <View style={styles.chipRow} accessibilityRole="radiogroup" testID="admin-auth-reg-modes">
            {modes.map(m => {
              const on = draft.registration_mode === m;
              return (
                <Pressable key={m} accessibilityRole="radio" accessibilityState={{ selected: on, checked: on }} aria-checked={on}
                  onPress={() => setDraft({ ...draft, registration_mode: m })}
                  style={[styles.chip, on && styles.chipOn]} testID={`admin-auth-mode-${m}`}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{tr(`users.auth.mode.${m}`)}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.providerBox} testID="admin-auth-github">
            <View style={styles.switchRow}>
              <Text style={styles.providerTitle}>{tr('users.auth.github')}</Text>
              <AppSwitch value={draft.github.enabled} onValueChange={v => setDraft({ ...draft, github: { ...draft.github, enabled: v } })} testID="admin-auth-github-enabled" />
            </View>
            <TextInput value={draft.github.client_id} onChangeText={v => setDraft({ ...draft, github: { ...draft.github, client_id: v } })}
              placeholder={tr('users.auth.clientId')} placeholderTextColor={colors.textMuted} autoCapitalize="none" autoCorrect={false} style={styles.input} testID="admin-auth-github-id" />
            <View style={styles.secretRow}>
              <TextInput value={draft.github.client_secret} editable={!draft.github.clear_secret}
                onChangeText={v => setDraft({ ...draft, github: { ...draft.github, client_secret: v, clear_secret: false } })}
                placeholder={tr(settings.github.has_client_secret ? 'users.auth.secretConfiguredPlaceholder' : 'users.auth.secretPlaceholder')}
                placeholderTextColor={colors.textMuted} secureTextEntry autoCapitalize="none" autoCorrect={false} style={[styles.input, styles.grow]} testID="admin-auth-github-secret" />
              {settings.github.has_client_secret ? (
                <Pressable accessibilityRole="button" onPress={() => setDraft({ ...draft, github: { ...draft.github, clear_secret: !draft.github.clear_secret, client_secret: '' } })}
                  style={[styles.smallBtn, draft.github.clear_secret && styles.smallBtnDanger]} testID="admin-auth-github-clear">
                  <Text style={[styles.smallBtnText, draft.github.clear_secret && { color: colors.failed }]}>
                    {tr(draft.github.clear_secret ? 'users.auth.willClear' : 'users.auth.clearSecret')}
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <TextInput value={draft.github.callback_url} onChangeText={v => setDraft({ ...draft, github: { ...draft.github, callback_url: v } })}
              placeholder={tr('users.auth.callbackUrl')} placeholderTextColor={colors.textMuted} autoCapitalize="none" autoCorrect={false} style={styles.input} testID="admin-auth-github-callback" />
          </View>

          <View style={styles.providerBox} testID="admin-auth-feishu">
            <View style={styles.switchRow}>
              <Text style={styles.providerTitle}>{tr('users.auth.feishu')}</Text>
              <AppSwitch value={draft.feishu.enabled} onValueChange={v => setDraft({ ...draft, feishu: { ...draft.feishu, enabled: v } })} testID="admin-auth-feishu-enabled" />
            </View>
            <View style={styles.chipRow}>
              {domains.map(dom => {
                const on = draft.feishu.domain === dom;
                return (
                  <Pressable key={dom} accessibilityRole="radio" accessibilityState={{ selected: on, checked: on }} aria-checked={on}
                    onPress={() => setDraft({ ...draft, feishu: { ...draft.feishu, domain: dom } })}
                    style={[styles.chip, on && styles.chipOn]} testID={`admin-auth-feishu-domain-${dom}`}>
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{tr(`users.auth.domain.${dom}`)}</Text>
                  </Pressable>
                );
              })}
            </View>
            <TextInput value={draft.feishu.app_id} onChangeText={v => setDraft({ ...draft, feishu: { ...draft.feishu, app_id: v } })}
              placeholder={tr('users.auth.appId')} placeholderTextColor={colors.textMuted} autoCapitalize="none" autoCorrect={false} style={styles.input} testID="admin-auth-feishu-id" />
            <View style={styles.secretRow}>
              <TextInput value={draft.feishu.app_secret} editable={!draft.feishu.clear_secret}
                onChangeText={v => setDraft({ ...draft, feishu: { ...draft.feishu, app_secret: v, clear_secret: false } })}
                placeholder={tr(settings.feishu.has_app_secret ? 'users.auth.secretConfiguredPlaceholder' : 'users.auth.secretPlaceholder')}
                placeholderTextColor={colors.textMuted} secureTextEntry autoCapitalize="none" autoCorrect={false} style={[styles.input, styles.grow]} testID="admin-auth-feishu-secret" />
              {settings.feishu.has_app_secret ? (
                <Pressable accessibilityRole="button" onPress={() => setDraft({ ...draft, feishu: { ...draft.feishu, clear_secret: !draft.feishu.clear_secret, app_secret: '' } })}
                  style={[styles.smallBtn, draft.feishu.clear_secret && styles.smallBtnDanger]} testID="admin-auth-feishu-clear">
                  <Text style={[styles.smallBtnText, draft.feishu.clear_secret && { color: colors.failed }]}>
                    {tr(draft.feishu.clear_secret ? 'users.auth.willClear' : 'users.auth.clearSecret')}
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <TextInput value={draft.feishu.callback_url} onChangeText={v => setDraft({ ...draft, feishu: { ...draft.feishu, callback_url: v } })}
              placeholder={tr('users.auth.callbackUrl')} placeholderTextColor={colors.textMuted} autoCapitalize="none" autoCorrect={false} style={styles.input} testID="admin-auth-feishu-callback" />
          </View>

          <Pressable accessibilityRole="button" disabled={saving} onPress={() => { void saveConfig(); }}
            style={({ pressed }) => [styles.primaryBtn, (pressed || saving) && styles.pressed]} testID="admin-auth-save">
            {saving ? <ActivityIndicator size="small" color={colors.onAccent} /> : null}
            <Text style={styles.primaryBtnText}>{tr(saving ? 'users.auth.saving' : 'users.auth.save')}</Text>
          </Pressable>
        </View>
      </SettingsGroup>

      {users !== null && users !== undefined ? (
        <SettingsGroup title={tr('users.gov.title')} separators={false} testID="admin-user-governance-group">
          <View style={styles.section}>
            <TextInput value={query} onChangeText={setQuery} placeholder={tr('users.searchMembers')} placeholderTextColor={colors.textMuted}
              autoCapitalize="none" autoCorrect={false} style={styles.input} testID="admin-gov-search" />
            <View style={styles.chipRow} testID="admin-gov-filters">
              {filters.map(f => {
                const on = statusFilter === f;
                const label = f === 'pending' && pendingCount > 0
                  ? `${tr('users.gov.status.pending')} (${pendingCount})`
                  : tr(f === 'all' ? 'users.allRoles' : `users.gov.status.${f}`);
                return (
                  <Pressable key={f} accessibilityRole="button" accessibilityState={{ selected: on }}
                    onPress={() => setStatusFilter(f)} style={[styles.chip, on && styles.chipOn]} testID={`admin-gov-filter-${f}`}>
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
            {shownUsers.length === 0 ? <Text style={styles.hint}>{tr('users.noMemberMatch')}</Text> : shownUsers.map(u => {
              const st = normalizeAdminUserStatus(u.status);
              const busy = busyUserId === u.user_id;
              const allowDisable = canDisableAdminUser(u, myId);
              const stColor = st === 'active' ? colors.running : st === 'pending' ? colors.blocked : colors.failed;
              const providers = (u.identities ?? []).map(i => i.provider).filter(Boolean);
              return (
                <View key={u.user_id} style={styles.userCard} testID={`admin-gov-user-${u.username}`}>
                  <View style={styles.userTop}>
                    <Text style={styles.userName} numberOfLines={1}>
                      {`${u.display_name || u.username}${u.user_id === myId ? tr('users.you') : ''}`}
                    </Text>
                    <View style={[styles.statusPill, { backgroundColor: mixHex(colors.card, stColor, 0.14) }]}>
                      <Text style={[styles.statusText, { color: stColor }]}>{tr(`users.gov.status.${st}`)}</Text>
                    </View>
                  </View>
                  <Text style={styles.hint} numberOfLines={1}>
                    {`${u.username} · ${tr('users.gov.sessions', { count: u.active_sessions ?? 0 })}${providers.length ? ` · ${providers.join(', ')}` : ''}`}
                  </Text>
                  <View style={styles.actionRow}>
                    {st === 'pending' ? (
                      <Pressable accessibilityRole="button" disabled={busy} onPress={() => { void runUserStatus(u, 'active'); }}
                        style={[styles.smallBtn, styles.smallBtnAccent]} testID={`admin-gov-approve-${u.username}`}>
                        <Text style={[styles.smallBtnText, { color: colors.accent }]}>{tr('users.gov.approve')}</Text>
                      </Pressable>
                    ) : null}
                    {st !== 'disabled' ? (
                      <Pressable accessibilityRole="button" disabled={busy || !allowDisable} onPress={() => { void runUserStatus(u, 'disabled'); }}
                        style={[styles.smallBtn, styles.smallBtnDanger, (!allowDisable || busy) && styles.disabled]} testID={`admin-gov-disable-${u.username}`}>
                        <Text style={[styles.smallBtnText, { color: colors.failed }]}>{tr('users.gov.disable')}</Text>
                      </Pressable>
                    ) : (
                      <Pressable accessibilityRole="button" disabled={busy} onPress={() => { void runUserStatus(u, 'active'); }}
                        style={[styles.smallBtn, styles.smallBtnAccent]} testID={`admin-gov-enable-${u.username}`}>
                        <Text style={[styles.smallBtnText, { color: colors.accent }]}>{tr('users.gov.enable')}</Text>
                      </Pressable>
                    )}
                    <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setResetTarget(u); setNewPassword(''); setResetErr(''); }}
                      style={styles.smallBtn} testID={`admin-gov-reset-pw-${u.username}`}>
                      <Text style={styles.smallBtnText}>{tr('users.gov.resetPassword')}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" disabled={busy} onPress={() => { void runRevoke(u); }}
                      style={styles.smallBtn} testID={`admin-gov-revoke-${u.username}`}>
                      <Text style={styles.smallBtnText}>{tr('users.gov.revokeSessions')}</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        </SettingsGroup>
      ) : null}

      {resetTarget ? (
        <DialogFrame
          title={tr('users.gov.resetDialogTitle', { name: resetTarget.display_name || resetTarget.username })}
          closeLabel={tr('users.close')}
          onClose={() => setResetTarget(null)}
          testID="admin-gov-reset-dialog"
          footer={(
            <View style={styles.actionRow}>
              <Pressable accessibilityRole="button" onPress={() => setResetTarget(null)} style={styles.smallBtn}>
                <Text style={styles.smallBtnText}>{tr('users.cancel')}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={newPassword.length < 8 || !!busyUserId}
                onPress={() => { void submitReset(); }}
                style={[styles.primaryBtn, (newPassword.length < 8 || !!busyUserId) && styles.disabled]} testID="admin-gov-reset-confirm">
                <Text style={styles.primaryBtnText}>{tr('users.save')}</Text>
              </Pressable>
            </View>
          )}
        >
          <View style={styles.section}>
            <Text style={styles.hint}>{tr('users.gov.resetHint')}</Text>
            <TextInput value={newPassword} onChangeText={setNewPassword} placeholder={tr('users.passwordHint')}
              placeholderTextColor={colors.textMuted} secureTextEntry autoCapitalize="none" autoCorrect={false}
              style={styles.input} testID="admin-gov-reset-input" />
            {resetErr ? <Text style={[styles.hint, { color: colors.failed }]}>{resetErr}</Text> : null}
          </View>
        </DialogFrame>
      ) : null}
    </View>
  );
}

const makeStyles = () => StyleSheet.create({
  wrap: { gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.65 },
  disabled: { opacity: 0.45 },
  section: { padding: spacing.md, gap: spacing.sm },
  label: { color: colors.text, fontSize: typeScale.small, fontWeight: weight.strong },
  hint: { color: colors.textSecondary, fontSize: typeScale.caption, lineHeight: 18 },
  providerBox: { gap: spacing.xs, padding: spacing.sm, borderRadius: radius.control, backgroundColor: colors.subtleFill, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  providerTitle: { color: colors.text, fontSize: typeScale.small, fontWeight: weight.strong },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 },
  secretRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  input: { minHeight: 40, paddingHorizontal: spacing.sm, borderRadius: radius.control, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, color: colors.text, fontSize: typeScale.small },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: { minHeight: 34, paddingHorizontal: spacing.sm, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  chipOn: { borderColor: colors.accent, backgroundColor: colors.tonalBg },
  chipText: { color: colors.textSecondary, fontSize: typeScale.caption, fontWeight: weight.medium },
  chipTextOn: { color: colors.accent, fontWeight: weight.strong },
  primaryBtn: { minHeight: 40, paddingHorizontal: spacing.md, borderRadius: radius.control, backgroundColor: colors.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  primaryBtnText: { color: colors.onAccent, fontSize: typeScale.small, fontWeight: weight.strong },
  smallBtn: { minHeight: 34, paddingHorizontal: spacing.sm, borderRadius: radius.control, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.subtleFill, alignItems: 'center', justifyContent: 'center' },
  smallBtnAccent: { borderColor: colors.accent, backgroundColor: colors.tonalBg },
  smallBtnDanger: { borderColor: colors.failed, backgroundColor: mixHex(colors.card, colors.failed, 0.08) },
  smallBtnText: { color: colors.text, fontSize: typeScale.caption, fontWeight: weight.medium },
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs, padding: spacing.sm, borderRadius: radius.control },
  bannerErr: { backgroundColor: mixHex(colors.card, colors.failed, 0.12) },
  bannerOk: { backgroundColor: mixHex(colors.card, colors.running, 0.12) },
  bannerText: { flex: 1, fontSize: typeScale.caption, fontWeight: weight.strong, lineHeight: 18 },
  userCard: { gap: 6, padding: spacing.sm, borderRadius: radius.control, backgroundColor: colors.subtleFill, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  userTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  userName: { color: colors.text, fontSize: typeScale.small, fontWeight: weight.strong, flex: 1 },
  statusPill: { paddingHorizontal: spacing.xs + 2, paddingVertical: 2, borderRadius: radius.pill },
  statusText: { fontSize: typeScale.caption, fontWeight: weight.strong },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, justifyContent: 'flex-end' },
});

let styles = makeStyles();
onThemeChange(() => { styles = makeStyles(); });
