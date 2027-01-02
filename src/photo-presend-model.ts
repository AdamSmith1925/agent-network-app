import type { PickedImage } from './attach';
import { canAnnotateDraftItem } from './image-annotator-ui-model';

type Photo = PickedImage;
export function createPhotoPresend({
  preview, display, append, release,
}: {
  preview: boolean;
  display: (photo: Photo | null) => void;
  append: (items: Photo[]) => void;
  release: (item: Photo) => void;
}) {
  let active = false;
  let editing: Photo | null = null;
  let pending: Photo | null = null;
  let committed: string | null = null;
  function close(image: Photo | null) {
    if (!image || editing !== image) return;
    editing = null;
    display(null);
  }

  return {
    activate() {
      active = true;
      return () => {
        active = false;
        editing = null;
        pending = null;
      };
    },
    picked(selection: Photo[] | Photo | null) {
      const items = Array.isArray(selection) ? selection : selection ? [selection] : [];
      if (!active) return items.forEach(release);
      // Never send a batch from a screen that previews just one item.
      if (!preview || items.length !== 1 || !canAnnotateDraftItem(items[0])) {
        if (items.length) append(items);
        return;
      }
      editing = items[0];
      display(editing);
    },
    close,
    send(image: Photo | null, originalUri: string, result: Photo) {
      if (!active || !image || editing !== image || originalUri !== image.uri) {
        // A stale export still owns its output, unless a duplicate callback
        // refers to the exact file already handed over to the draft.
        if (result.uri !== originalUri && result.uri !== committed) release(result);
        return;
      }
      committed = result.uri;
      close(image);
      pending = { ...result, preserveImageBytes: true };
      append([pending]);
    },
    takeSend(accepted: readonly Photo[]): boolean {
      const item = pending;
      pending = null;
      return active && !!item && accepted.includes(item);
    },
  };
}
