import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import type { PickedImage } from './attach';
import { releaseClipboardAttachment } from './clipboard-attachment';
import { outboxAttachmentUris } from './outbox';
import { createPhotoPresend } from './photo-presend-model';
import { cleanupManagedImageTempUri, purgeOrphanedImageTempFiles } from './image-temp-files';

const nativePicker = Platform.OS === 'android' || Platform.OS === 'ios';
let startedPurge = false;

export function releasePhotoAttachment(item: PickedImage | null) {
  if (!item) return;
  releaseClipboardAttachment(item);
  if (nativePicker) void cleanupManagedImageTempUri(item.uri);
}

export function usePhotoPresend({ scope, desktop, enabled, attached, append, submit }: {
  scope: string | null;
  desktop: boolean;
  enabled: boolean;
  attached: PickedImage[];
  append: (items: PickedImage[]) => void;
  submit: () => Promise<void>;
}) {
  // A picker can resolve after switching chat, even A → B → A. Invalidate its
  // callbacks on the first switch, not just when the alias happens to differ.
  const [image, setImage] = useState<PickedImage | null>(null);
  const session = useMemo(() => createPhotoPresend({
    preview: nativePicker && !desktop, display: setImage, append, release: releasePhotoAttachment,
  }), [scope, enabled, desktop, append]);

  useLayoutEffect(() => {
    setImage(null);
    if (enabled) return session.activate();
  }, [session, enabled]);

  useEffect(() => {
    // Once per process. Other chats can have live drafts or retries in memory.
    if (!nativePicker || startedPurge) return;
    startedPurge = true;
    const keepUris = outboxAttachmentUris();
    for (const item of attached) keepUris.add(item.uri);
    void purgeOrphanedImageTempFiles({ keepUris });
  }, [attached]);

  // Wait for React to commit the accepted photo and recalculate send limits,
  // attachment routing and draft state. Never send the old draft on rejection.
  useLayoutEffect(() => {
    if (session.takeSend(attached)) void submit();
  }, [session, attached, submit]);

  return {
    image,
    picked: session.picked,
    close: () => session.close(image),
    send: (uri: string, result: PickedImage) => session.send(image, uri, result),
  };
}
