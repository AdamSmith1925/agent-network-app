import assert from 'node:assert/strict';
import { albumSession } from './album-preview-model';
import { plusPanelItems } from './composer-plus-panel';
import type { PickedImage } from './attach';
import './i18n-chat';
import { t, setLanguagePreference } from './i18n';

const file = (name: string, mimeType = 'image/jpeg'): PickedImage => ({ uri: 'file:///' + name, fileName: name, mimeType });
const a = file('a.jpg'), b = file('b.jpg'), video = file('v.mp4', 'video/mp4');
const first = file('first.jpg'), second = file('second.jpg');
const dropped: string[] = [];
const release = (item: PickedImage) => dropped.push(item.uri);
{
  const base = [a, video, b];
  const session = albumSession(base, null, release);
  assert.equal(session.count, 2);
  assert.equal(session.photo(1), b);
  session.replace(1, b.uri, first);
  session.replace(1, first.uri, second);
  assert.deepEqual(dropped.splice(0), [first.uri]);
  assert.equal(session.commit([...base], true), null, 'never submit over a changed draft');
  assert.deepEqual(session.commit(base, true), [
    { ...a, preserveImageBytes: true }, video, { ...second, preserveImageBytes: true },
  ]);
  assert.equal(session.commit(base, true), null, 'only one send');
  session.cancel();
  assert.deepEqual(dropped.splice(0), [b.uri]);
}
{
  const base = [a, b];
  const session = albumSession(base, null, release);
  session.replace(0, a.uri, first);
  session.cancel();
  session.cancel();
  session.replace(1, b.uri, second);
  assert.deepEqual(dropped.splice(0), [first.uri, second.uri], 'cancel and late export only release new files');
  assert.deepEqual(base, [a, b]);
  assert.equal(session.commit(base, true), null);
}
{
  const base = [video];
  const session = albumSession(base, [b, a], release);
  session.replace(0, b.uri, first);
  session.reset();
  assert.equal(session.photo(0), b);
  assert.deepEqual(dropped.splice(0), [first.uri]);
  assert.deepEqual(session.commit(base, false), [video, b, a], 'confirm keeps order and quality choice');
}
{
  const base = [a, a];
  const session = albumSession(base, null, release);
  session.replace(0, a.uri, first);
  assert.deepEqual(session.commit(base, false), [{ ...first, preserveImageBytes: true }, a]);
  assert.deepEqual(dropped, [], 'same URI still referenced');
}
for (const os of ['ios', 'android']) {
  const env = { os, desktop: false, albumPreview: true, attachEnabled: true };
  assert.deepEqual(plusPanelItems(env).map(i => i.key), ['album', 'albumPreview', 'file', 'camera']);
  for (const extra of [{ desktop: true }, { attachEnabled: false }, { albumPreview: false }]) {
    assert(!plusPanelItems({ ...env, ...extra }).some(i => i.key === 'albumPreview'));
  }
}
for (const lang of ['zh', 'en'] as const) {
  setLanguagePreference(lang);
  assert.equal(t('album.preview', { count: 2 }), lang === 'zh' ? '预览(2)' : 'Preview (2)');
  assert.equal(t('album.send', { count: 2 }), lang === 'zh' ? '发送(2)' : 'Send (2)');
  assert.equal(t('chat.plus.albumPreview'), lang === 'zh' ? '选图预览' : 'Preview & edit');
}
console.log('PASS album entry, order, mixed draft, ownership, late export, duplicate send and i18n');
