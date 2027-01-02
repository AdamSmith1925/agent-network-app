import type { PickedImage } from './attach';
import { canAnnotateDraftItem } from './image-annotator-ui-model';

// Draft items are borrowed. The preview owns only new picker results and exports
// until explicit confirmation or send. Track positions, not URIs (duplicates).
export function albumSession(base: PickedImage[], picks: PickedImage[] | null, release: (file: PickedImage) => void) {
  const source = picks ?? base;
  const positions = source.flatMap((item, index) => canAnnotateDraftItem(item) ? [index] : []);
  const items = [...source];
  let active = true;
  const discardEdits = () => {
    for (const pos of positions) {
      if (items[pos] !== source[pos]) release(items[pos]);
      items[pos] = source[pos];
    }
  };
  return {
    base,
    fromPicker: !!picks,
    count: positions.length,
    photo: (index: number) => items[positions[index]],
    replace(index: number, originalUri: string, result: PickedImage) {
      const pos = positions[index];
      const current = items[pos];
      if (!active || current?.uri !== originalUri) {
        if (!items.some(item => item.uri === result.uri)) release(result);
        return;
      }
      if (current !== source[pos] && current.uri !== result.uri) release(current);
      items[pos] = { ...result, preserveImageBytes: true };
    },
    reset() {
      if (active) discardEdits();
    },
    cancel() {
      if (!active) return;
      active = false;
      discardEdits();
      picks?.forEach(release);
    },
    commit(current: PickedImage[], original: boolean): PickedImage[] | null {
      if (!active || current !== base || !positions.length) return null;
      active = false;
      for (const pos of positions) {
        const item = items[pos];
        if (item.uri !== source[pos].uri && !items.some(other => other.uri === source[pos].uri)) release(source[pos]);
        if (original) items[pos] = { ...item, preserveImageBytes: true };
      }
      return picks ? [...base, ...items] : items;
    },
  };
}
