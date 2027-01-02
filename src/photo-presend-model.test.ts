import assert from 'node:assert/strict';
import type { PickedImage } from './attach';
import { createPhotoPresend } from './photo-presend-model';
import { addToDraft, MAX_DRAFT_IMAGES } from './image-draft';

const photo = (name: string): PickedImage => ({ uri: 'file:///' + name, fileName: name, mimeType: 'image/jpeg' });
const a = photo('a.jpg');
const b = photo('b.jpg');
const edited = photo('edited.jpg');
const video = { ...photo('clip.mp4'), mimeType: 'video/mp4' };
function setup(preview = true, draft: PickedImage[] = []) {
  const state = { draft, shown: null as PickedImage | null, released: [] as PickedImage[] };
  const session = createPhotoPresend({
    preview,
    display(image) { state.shown = image; },
    append(items) {
      const { next, rejected } = addToDraft(state.draft, items);
      state.draft = next;
      state.released.push(...rejected);
    },
    release(item) { state.released.push(item); },
  });
  const leave = session.activate();
  return { state, session, leave };
}

for (const source of [a, [a]]) {
  for (const result of [a, edited]) {
    const { session, state } = setup(true, [b]);
    session.picked(source);
    assert.equal(state.shown, a);
    assert.deepEqual(state.draft, [b]);
    assert.equal(session.takeSend(state.draft), false);
    session.send(a, a.uri, result);
    session.send(a, a.uri, result);
    session.close(a);
    assert.equal(state.shown, null);
    assert.deepEqual(state.draft, [b, { ...result, preserveImageBytes: true }]);
    assert.equal(session.takeSend(state.draft), true);
    assert.equal(session.takeSend(state.draft), false);
    assert.deepEqual(state.released, []);
  }
}
{
  const { session, state, leave } = setup();
  session.picked(null);
  session.picked([]);
  session.picked(a);
  session.close(a);
  session.send(a, a.uri, edited);
  assert.equal(session.takeSend(state.draft), false);
  assert.deepEqual(state.released, [edited]);
  session.picked(a);
  leave();
  session.picked(b);
  session.send(a, a.uri, edited);
  assert.deepEqual(state.draft, []);
  assert.equal(session.takeSend(state.draft), false);
}
for (const [preview, items] of [[false, [a]], [true, [video]], [true, [a, b]], [true, [video, a]]] as const) {
  const { session, state } = setup(preview);
  session.picked([...items]);
  assert.equal(state.shown, null);
  assert.deepEqual(state.draft, items);
  assert.equal(session.takeSend(state.draft), false);
}
{
  const { session, state } = setup(true, Array(MAX_DRAFT_IMAGES).fill(b));
  session.picked(a);
  session.send(a, a.uri, edited);
  assert.equal(state.released.length, 1);
  assert.equal(session.takeSend(state.draft), false);
}
console.log('PASS camera, album, direct and edited send, duplicate callbacks, cancel, stale chat, batch order, rejection');
