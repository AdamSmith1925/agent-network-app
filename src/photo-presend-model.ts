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
      };
    },
    picked(selection: Photo[] | Photo | null) {
      const items = Array.isArray(selection) ? selection : selection ? [selection] : [];
      if (!active) return items.forEach(release);
      // Never preview a batch from a screen that edits just one item.
      if (!preview || items.length !== 1 || !canAnnotateDraftItem(items[0])) {
        if (items.length) append(items);
        return;
      }
      editing = items[0];
      display(editing);
    },
    close,
    send(image: Photo | null, originalUri: string, result: Photo, edited?: boolean) {
      if (!active || !image || editing !== image || originalUri !== image.uri) {
        // A stale export still owns its output, unless a duplicate callback
        // refers to the exact file already handed over to the draft.
        if (result.uri !== originalUri && result.uri !== committed) release(result);
        return;
      }
      committed = result.uri;
      close(image);
      const wasEdited = edited ?? result.uri !== originalUri;
      append([wasEdited ? { ...result, preserveImageBytes: true } : result]);
    },
    takeSend(_accepted: readonly Photo[]): boolean {
      // Confirming in the pre-send editor only adds the photo to the composer draft;
      // users manually trigger chat send after typing optional text (#115).
      return false;
    },
  };
}
