import { useLayoutEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { pickImages, type PickedImage } from './attach';
import { addToDraft, remainingImageSlots } from './image-draft';
import { layoutOs } from './safe-area-runtime';
import { t } from './i18n';
import { albumSession } from './album-preview-model';
import { releasePhotoAttachment } from './use-photo-presend';
import type { AlbumControls, SelectionControls } from './AlbumPreview';

type Session = ReturnType<typeof albumSession>;
type Page = 'selected' | 'preview' | 'edit';
type State = { session: Session; page: Page; index: number; original: boolean };

export function useAlbumPreview({ scope, enabled, desktop, attached, attachedRef, setAttached, append, submit, setSendOriginal, hasText }: {
  scope: string | null;
  enabled: boolean;
  desktop: boolean;
  attached: PickedImage[];
  attachedRef: { current: PickedImage[] };
  setAttached: (items: PickedImage[]) => void;
  append: (items: PickedImage[]) => void;
  submit: () => Promise<void>;
  setSendOriginal: (original: boolean) => void;
  hasText: boolean;
}) {
  const mobile = !desktop && ['android', 'ios'].includes(layoutOs());
  const [state, setState] = useState<State | null>(null);
  const active = useRef<Session | null>(null);
  const generation = useRef(0);
  const pending = useRef<PickedImage[] | null>(null);
  const available = mobile && enabled;

  useLayoutEffect(() => {
    setState(null);
    return () => {
      generation.current++;
      active.current?.cancel();
      active.current = null;
      pending.current = null;
    };
  }, [scope, available]);

  useLayoutEffect(() => {
    // Only submit a complete batch committed in this conversation.
    if (pending.current === attached) {
      pending.current = null;
      void submit();
    }
    if (active.current && active.current.base !== attached) {
      active.current.cancel();
      active.current = null;
      setState(null);
    }
  }, [attached, submit]);

  function open(picks: PickedImage[] | null) {
    const session = albumSession(attachedRef.current, picks, releasePhotoAttachment);
    if (!session.count) { session.cancel(); return; }
    active.current?.cancel();
    active.current = session;
    setState({ session, page: picks ? 'selected' : 'preview', index: 0, original: true });
  }

  async function pick() {
    if (!available) return;
    const id = ++generation.current;
    const base = attachedRef.current;
    const limit = remainingImageSlots(base);
    if (limit <= 0) return Alert.alert(t('album.full'));
    const picks = await pickImages(limit).catch(() => {
      Alert.alert(t('chat.cannotOpen'), t('chat.albumFailed'));
      return [];
    });
    if (!picks.length) return;
    if (id !== generation.current || base !== attachedRef.current) return picks.forEach(releasePhotoAttachment);
    const check = addToDraft(base, picks);
    if (check.rejected.length) {
      picks.forEach(releasePhotoAttachment);
      return Alert.alert(check.notice || t('album.full'));
    }
    open(picks);
  }

  function finish(send: boolean) {
    if (!state || active.current !== state.session) return;
    const next = state.session.commit(attachedRef.current, send && state.original);
    if (!next) return;
    active.current = null;
    setState(null);
    if (!send) {
      append(next.slice(state.session.base.length));
      return;
    }
    pending.current = next;
    if (!state.original) setSendOriginal(false);
    attachedRef.current = next;
    setAttached(next);
  }

  function back() {
    if (!state || active.current !== state.session) return;
    if (state.page === 'edit') return setState({ ...state, page: 'preview' });
    if (state.page === 'preview' && state.session.fromPicker) {
      state.session.reset();
      return setState({ ...state, page: 'selected' });
    }
    state.session.cancel();
    active.current = null;
    setState(null);
  }

  const selection: SelectionControls | undefined = state?.page === 'selected' ? {
    count: state.session.count,
    photo: state.session.photo,
    preview: index => setState({ ...state, index, page: 'preview' }),
    confirm: () => finish(false),
  } : undefined;
  const preview: AlbumControls | undefined = state?.page === 'preview' ? {
    index: state.index, count: state.session.count, original: state.original,
    sendCount: attached.length + (state.session.fromPicker ? state.session.count : 0),
    withDraft: hasText || attached.length > (state.session.fromPicker ? 0 : state.session.count),
    move: by => setState(prev => prev && prev.session === state.session
      ? { ...prev, index: Math.max(0, Math.min(prev.session.count - 1, prev.index + by)) } : prev),
    toggleOriginal: () => setState({ ...state, original: !state.original }),
    edit: () => setState({ ...state, page: 'edit' }),
    send: () => finish(true),
  } : undefined;
  return {
    available, pick, openDraft: () => open(null),
    modal: state ? {
      mode: 'draft' as const,
      preview, selection,
      image: selection ? null : state.session.photo(state.index),
      onClose: back,
      onSave: (uri: string, result: PickedImage) => state.session.replace(state.index, uri, result),
    } : null,
  };
}
