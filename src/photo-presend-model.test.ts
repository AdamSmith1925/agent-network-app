import assert from 'node:assert/strict';
import type { PickedImage } from './attach';
import { createPhotoPresend } from './photo-presend-model';
import { addToDraft, MAX_DRAFT_IMAGES } from './image-draft';

import { initOutbox, outboxAdd, outboxAttachmentUris, outboxForAlias, outboxRemove, type OutboxEntry } from './outbox';
import { imagesForResend } from './resend-plan';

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
  for (const [result, wasEdited] of [[a, false], [edited, true]] as const) {
    const { session, state } = setup(true, [b]);
    session.picked(source);
    assert.equal(state.shown, a);
    assert.deepEqual(state.draft, [b]);
    assert.equal(session.takeSend(state.draft), false);
    session.send(a, a.uri, result, wasEdited);
    session.send(a, a.uri, result, wasEdited);
    session.close(a);
    assert.equal(state.shown, null);
    assert.deepEqual(state.draft, [b, wasEdited ? { ...result, preserveImageBytes: true } : result]);
    // #115: confirming only stages into draft and NEVER triggers immediate send.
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
  session.send(a, a.uri, edited, true);
  assert.equal(session.takeSend(state.draft), false);
  assert.deepEqual(state.released, [edited]);
  session.picked(a);
  leave();
  session.picked(b);
  session.send(a, a.uri, edited, true);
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
  session.send(a, a.uri, edited, true);
  assert.equal(state.released.length, 1);
  assert.equal(session.takeSend(state.draft), false);
}
{
  // Accumulating multiple single-photo confirmations into the same composer draft without auto-sending.
  const { session, state } = setup(true, []);
  session.picked(a);
  session.send(a, a.uri, a, false);
  session.picked(b);
  session.send(b, b.uri, edited, true);
  assert.deepEqual(state.draft, [a, { ...edited, preserveImageBytes: true }]);
  assert.equal(session.takeSend(state.draft), false);
}
{
  let disk: OutboxEntry[] = [];
  initOutbox([], entries => { disk = entries; });
  for (const [alias, item] of [['first', edited], ['second', b]] as const) {
    outboxAdd({ id: alias, alias, state: 'pending', content: '', createdAt: 1 }, [{ ...item, preserveImageBytes: true }]);
  }
  initOutbox(disk, () => {});
  assert.deepEqual(outboxAttachmentUris(), new Set([edited.uri, b.uri]));
  const restored = imagesForResend(outboxForAlias('first')[0], undefined, '').imgs[0];
  assert.equal(restored.preserveImageBytes, true);
  outboxRemove('first');
  assert.deepEqual(outboxAttachmentUris(), new Set([b.uri]));
}
console.log('PASS camera, album, direct and edited draft staging, zero auto-send, duplicate callbacks, cancel, stale chat, batch order, rejection');
