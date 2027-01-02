import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Image, Platform, Pressable, View } from 'react-native';
import { Text, TextInput } from './ui-text';
import { Ionicons } from './icons';
import { t } from './i18n';
import './i18n-user-avatar';
import './i18n-node-avatar';
import AliasAvatar from './AliasAvatar';
import AvatarPresetGrid from './AvatarPresetGrid';
import DialogFrame from './DialogFrame';
import { fetchHubNodes, putNodeAvatar, rememberSavedNodeAvatar, type HubConfig } from './api';
import { pickImages, type PickedImage } from './attach';
import { validateCustomAvatarUrl, NAMED_ALIAS_TO_FILE, poolFileNameForAlias } from './lib/avatar-resolve';
import { applyNodeAvatar, beginAvatarRead } from './lib/avatars';
import { avatarRadius, colors, radius, spacing } from './theme';
import { fetchAuthMe, HubRequestError } from './user-admin-api';
import { pickUserAvatar, prepareUserAvatar, sendAvatarFile, releasePreparedAvatar } from './user-avatar-local';
import { UserAvatarFileError, validateUserAvatarFile } from './user-avatar-upload';
import { canWriteNodeAvatar, postNodeAvatarWith, type AvatarTarget } from './node-avatar';

export function useNodeAvatarEditor(cfg: HubConfig, alias: string, node: AvatarTarget | null, readOnly: boolean) {
  const target = useMemo(() => ({}), [cfg.serverUrl, cfg.profileId, cfg.token, cfg.networkId, alias, node?.node_id, readOnly]);
  const [access, setAccess] = useState<{ target: object; issue: string }>();
  const [editing, edit] = useState<object | null>(null);
  useEffect(() => {
    setAccess(undefined);
    edit(null);
    if (readOnly || !node?.node_id) return;
    if (cfg.token.startsWith('ntok_')) { setAccess({ target, issue: 'nodeAvatar.denied' }); return; }
    let active = true;
    void fetchAuthMe(cfg, cfg.networkId).then(me => {
      if (active) setAccess({ target, issue: canWriteNodeAvatar(me, cfg.networkId) ? '' : 'nodeAvatar.denied' });
    }).catch(() => { if (active) setAccess({ target, issue: 'nodeAvatar.unavailable' }); });
    return () => { active = false; };
  }, [target]);
  const issue = !node?.node_id ? 'nodeAvatar.unregistered' : access?.target === target ? access.issue : 'userAvatar.loading';
  return {
    issue, allowed: !readOnly && !issue, open: () => edit(target),
    visible: !readOnly && !issue && editing === target, close: () => edit(null),
  };
}

export function AvatarCamera({ open }: { open: () => void }) {
  const [focused, setFocused] = useState(false);
  return <Pressable testID="node-avatar-camera" accessibilityRole="button" accessibilityLabel={t('nodeAvatar.edit')}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onPress={open}
    style={{ width: 44, height: 44, justifyContent: 'flex-end', alignItems: 'flex-start' }}>
    {({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => <>
      <View style={{ width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill,
        backgroundColor: hovered || pressed || focused ? colors.accent : colors.tonalBg }}>
        <Ionicons name="camera-outline" size={18} color={hovered || pressed || focused ? colors.onAccent : colors.accent} />
      </View>
      {Platform.OS === 'web' && (hovered || focused) && !pressed ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: -43, top: 48, backgroundColor: colors.text,
          borderRadius: radius.control, width: 116, paddingVertical: 4 }}>
          <Text style={{ textAlign: 'center', fontSize: 12, color: colors.bg }}>{t('nodeAvatar.edit')}</Text>
        </View>
      ) : null}
    </>}
  </Pressable>;
}

export default function AvatarEditSection({ cfg, alias, node, editor }: {
  cfg: HubConfig; alias: string; node: AvatarTarget | null; editor: ReturnType<typeof useNodeAvatarEditor>;
}) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md }}>
    <AliasAvatar alias={alias} size={44} target={node ? { cfg, node } : undefined} />
    {editor.allowed ? <Pressable accessibilityRole="button" testID="node-avatar-overview" onPress={editor.open}
      style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ color: colors.accent }}>{t('nodeAvatar.edit')}</Text>
    </Pressable> : <Text testID="avatar-no-node-note" style={{ flex: 1, color: colors.textMuted }}>{t(editor.issue)}</Text>}
  </View>;
}

type Photo = { image: PickedImage; uri: string };
function dispose(photo: Photo) {
  if (photo.image.webFile) URL.revokeObjectURL(photo.uri);
  else releasePreparedAvatar(photo.image);
}

function failure(error: unknown, upload: boolean) {
  if (error instanceof UserAvatarFileError) return 'userAvatar.file.' + error.key;
  if (error instanceof HubRequestError) {
    if (error.status === 403 || error.status === 401) return 'nodeAvatar.denied';
    if ([404, 405, 501].includes(error.status)) return upload ? 'nodeAvatar.unsupported' : 'nodeAvatar.notFound';
    if (error.status === 429) return 'nodeAvatar.limited';
    if (error.status === 413) return 'userAvatar.file.size';
    if (error.status === 400) return upload ? 'userAvatar.file.decode' : 'userAvatar.invalid';
  }
  return 'nodeAvatar.failed';
}

export function NodeAvatarDialog({ cfg, node, onSaved, close }: {
  cfg: HubConfig; node: AvatarTarget; onSaved: (value: string | null) => void; close: () => void;
}) {
  // Freeze the original identity even if the app corrects the active network mid-request.
  const [scope] = useState(() => ({ ...cfg }));
  const [value, setValue] = useState(node.avatar_url ?? null);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [url, setUrl] = useState(value?.startsWith('http') ? value : '');
  const [urlOpen, setUrlOpen] = useState(false);
  const [stage, setStage] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; key: string } | null>(null);
  const busy = !!stage;
  const saving = stage === 'userAvatar.busy' || stage === 'userAvatar.uploading';
  const locked = useRef(false);
  const alive = useRef(true);
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => () => { if (photo) dispose(photo); }, [photo]);
  const choose = (path: string | null) => {
    setPhoto(null); setValue(path); setUrlOpen(false); setMsg(null);
  };
  async function pick() {
    if (locked.current) return;
    locked.current = true;
    setMsg(null); setStage('userAvatar.selecting');
    try {
      const raw = Platform.OS === 'web' ? await pickUserAvatar() : (await pickImages(1))[0];
      if (!raw || !alive.current) return;
      validateUserAvatarFile(raw);
      setStage('userAvatar.preparing');
      const image = await prepareUserAvatar(raw);
      if (!alive.current) { releasePreparedAvatar(image); return; }
      try {
        validateUserAvatarFile(image);
        setPhoto({ image, uri: image.webFile ? URL.createObjectURL(image.webFile) : image.uri });
        setUrlOpen(false);
      } catch (e) { releasePreparedAvatar(image); throw e; }
    } catch (e) {
      if (alive.current) setMsg({ ok: false, key: failure(e, true) });
    } finally { locked.current = false; if (alive.current) setStage(''); }
  }
  async function save() {
    if (locked.current) return;
    const custom = urlOpen ? validateCustomAvatarUrl(url) : null;
    if (custom && !custom.ok) { setMsg({ ok: false, key: 'userAvatar.invalid' }); return; }
    locked.current = true;
    setMsg(null);
    const upload = !urlOpen && photo;
    setStage(upload ? 'userAvatar.uploading' : 'userAvatar.busy');
    try {
      let saved: string | null;
      if (upload) saved = await postNodeAvatarWith(scope, node, upload.image, sendAvatarFile);
      else {
        const result = await putNodeAvatar(scope, node.node_id, custom?.url ?? value);
        if (!result.ok) throw new HubRequestError('avatar_failed', result.status ?? 0);
        saved = result.avatar_url;
      }
      rememberSavedNodeAvatar(scope, node.node_id, saved);
      applyNodeAvatar(scope, node, saved);
      const accept = beginAvatarRead(scope);
      void fetchHubNodes(scope, { light: true }).then(r => accept(r.nodes)).catch(() => {});
      if (alive.current) { onSaved(saved); close(); }
    } catch (e) {
      if (alive.current) setMsg({ ok: false, key: failure(e, !!upload) });
    } finally { locked.current = false; if (alive.current) setStage(''); }
  }
  const selected = photo || urlOpen ? null : !value ? NAMED_ALIAS_TO_FILE[node.alias] ?? poolFileNameForAlias(node.alias)
    : value.startsWith('/avatars/') ? value.slice(9) : null;
  const cancel = () => { if (!saving) close(); };
  const action = (id: string, label: string, press: () => void, primary = false, disabled = busy) =>
    <Pressable testID={'node-avatar-' + id} accessibilityRole="button" disabled={disabled} onPress={press}
      style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radius.control,
        justifyContent: 'center', backgroundColor: primary ? colors.accent : colors.groupedRow, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 })}>
      <Text style={{ color: primary ? colors.onAccent : colors.text, fontSize: 14, fontWeight: '600' }}>{t(label)}</Text>
    </Pressable>;
  const footer = <View style={{ gap: spacing.sm }}>
    {msg ? <Text testID="avatar-save-error" accessibilityLiveRegion="polite"
      style={{ color: msg.ok ? colors.running : colors.failed }}>{t(msg.key)}</Text> : null}
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm }}>
      {action('cancel', 'nodeAvatar.cancel', cancel, false, saving)}
      {action('save', stage || 'nodeAvatar.save', save, true, busy || (!photo && !urlOpen && value === (node.avatar_url ?? null)))}
    </View>
  </View>;
  return <DialogFrame title={t('nodeAvatar.title')} testID="node-avatar-dialog" maxWidth={580}
    onClose={cancel} closeLabel={t('userAvatar.close')} footer={footer} trapFocus>
    <View style={{ gap: spacing.sm, alignItems: 'center' }}>
      {photo && !urlOpen ? <Image testID="node-avatar-preview-file" source={{ uri: photo.uri }}
        style={{ width: 80, height: 80, borderRadius: avatarRadius(80) }} />
        : <AliasAvatar alias={node.alias} size={80} target={{ cfg, node: { ...node, avatar_url: value } }} />}
      <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '600' }}>{node.alias}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm }}>
        {action('upload', 'userAvatar.upload', pick, true)}
        {action('reset', 'userAvatar.reset', () => choose(null))}
      </View>
      <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t('userAvatar.uploadHint')}</Text>
    </View>
    <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('userAvatar.presets')}</Text>
    <AvatarPresetGrid activePoolFile={selected} prefix="node-avatar" disabled={busy} apply={choose} />
    <Pressable accessibilityRole="button" testID="node-avatar-url-toggle" accessibilityState={{ expanded: urlOpen }}
      disabled={busy} onPress={() => { setUrlOpen(!urlOpen); setMsg(null); }}
      style={{ flexDirection: 'row', minHeight: 44, gap: spacing.sm, alignItems: 'center' }}>
      <Text style={{ color: colors.accent }}>{t('userAvatar.useUrl')}</Text>
      <Ionicons name={urlOpen ? 'chevron-up' : 'chevron-down'} size={14} color={colors.accent} />
    </Pressable>
    {urlOpen ? <>
      <TextInput testID="node-avatar-url" accessibilityLabel={t('userAvatar.url')} placeholder={t('userAvatar.url')}
        placeholderTextColor={colors.textMuted} autoCapitalize="none" autoCorrect={false} keyboardType="url"
        value={url} editable={!busy} onChangeText={setUrl}
        style={{ paddingHorizontal: spacing.md, minHeight: 44, borderWidth: 1, borderColor: colors.border, color: colors.text, borderRadius: radius.control }} />
      <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t('userAvatar.remote')}</Text>
    </> : null}
  </DialogFrame>;
}
