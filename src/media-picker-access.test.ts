import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { setLanguagePreference, t } from './i18n';

type Button = { text: string; onPress?: () => Promise<void> };
const alerts: { title: string; message: string; buttons?: Button[] }[] = [];
const platform = { OS: 'ios' };
let settings = 0;
let failSettings = false;
mock.module('react-native', () => ({
  Platform: platform,
  Alert: { alert: (title: string, message: string, buttons?: Button[]) => alerts.push({ title, message, buttons }) },
  Linking: { async openSettings() { settings++; if (failSettings) throw new Error('unavailable'); } },
}));
const request = async () => permission;
let permission = { granted: false, accessPrivileges: 'none' };
let launches = 0;
let lastQuality = 0;
let failure = '';
const photo = { uri: 'file:///fixture.jpg', width: 640, height: 480, fileSize: 1234, type: 'image' };
let result: unknown = { canceled: false, assets: [photo] };
const launch = async ({ quality }: { quality: number }) => {
  launches++;
  lastQuality = quality;
  if (failure) throw new Error(failure);
  return result;
};
mock.module('expo-image-picker', () => ({
  requestCameraPermissionsAsync: request, requestMediaLibraryPermissionsAsync: request,
  launchCameraAsync: launch, launchImageLibraryAsync: launch, VideoExportPreset: { Passthrough: 0 },
}));
mock.module('expo-document-picker', () => ({}));
mock.module('expo-file-system/legacy', () => ({}));
mock.module('expo-image-manipulator', () => ({ ImageManipulator: null, SaveFormat: null }));
const { prepareForUpload, pickImages, pickGalleryMedia, pickCameraPhoto } = await import('./attach');

for (const language of ['en', 'zh'] as const) {
  setLanguagePreference(language);
  assert.deepEqual(await pickImages(1), []);
  assert.deepEqual(await pickGalleryMedia(2), []);
  assert.equal(await pickCameraPhoto(), null);
  assert.equal(launches, 0);
  assert.equal(alerts.length, 3);
  for (const [i, alert] of alerts.entries()) {
    assert.equal(alert.title, t('chat.cannotOpen'));
    assert.equal(alert.message, t(i === 2 ? 'chat.cameraPermission' : 'chat.albumPermission'));
    assert.match(alert.message, language === 'en' ? /settings/i : /设置/);
    assert.equal(alert.buttons?.[1].text, language === 'en' ? 'Open settings' : '打开设置');
  }
  assert.equal(settings, language === 'en' ? 0 : 1);
  await alerts[0].buttons![1].onPress!();
  alerts.length = 0;
}
assert.equal(settings, 2);
failSettings = true;
await pickCameraPhoto();
await alerts.pop()!.buttons![1].onPress!();
assert.equal(alerts.pop()!.message, t('chat.pickerManualSettings'));
permission = { granted: true, accessPrivileges: 'limited' };
assert.equal((await pickGalleryMedia(2))[0].uri, photo.uri);
assert.equal((await pickCameraPhoto())?.width, photo.width);
assert.equal(lastQuality, 1);
const finalImage = { ...photo, fileName: 'photo.jpg', mimeType: 'image/jpeg', preserveImageBytes: true };
const { willCompressBeforeUpload } = await import('./image-draft');
assert.equal(willCompressBeforeUpload(finalImage, { original: false, platform: 'ios' }), false);
assert.equal(await prepareForUpload(finalImage, false), finalImage);
result = { canceled: true, assets: null };
assert.equal(await pickCameraPhoto(), null);
assert.deepEqual(await pickGalleryMedia(2), []);
assert.deepEqual(await pickImages(0), []);
assert.equal(alerts.length, 0);
result = { canceled: false, assets: [] };
await pickCameraPhoto();
assert.equal(alerts.pop()!.message, t('chat.cameraFailed'));
failure = 'EACCES file:///private/test.jpg';
await pickGalleryMedia(2);
assert.equal(alerts.pop()!.message, t('chat.albumPermission'));
failure = 'read error file:///private/test.jpg';
await pickImages(1);
assert.equal(alerts.pop()!.message, t('chat.albumFailed'));
platform.OS = 'android';
failure = 'unregistered ActivityResultLauncher';
await pickCameraPhoto();
assert.equal(alerts.pop()!.message, t('chat.pickerNeedsRestart'));
assert.equal(alerts.length, 0);
console.log('PASS photo permissions, limited access, settings, cancellation and safe error messages');
