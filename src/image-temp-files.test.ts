// #94 (PR 1) — Unit tests for managed image editor temp files, cancel/commit cleanup,
// orphan sweeping on startup, and zero-path-logging privacy invariant.
import { readFileSync } from 'node:fs';
import {
  ANNOTATOR_TEMP_SUBDIR,
  __resetManagedImageTempRegistryForTest,
  adoptManagedImageTempFile,
  buildManagedTempFileUri,
  cleanupManagedImageTempUri,
  cleanupManagedImageTempUris,
  createEditorTempSession,
  getRegisteredManagedImageTempUris,
  isManagedImageTempUri,
  isManagedSubdirUri,
  purgeOrphanedImageTempFiles,
  registerManagedImageTempUri,
  type ImageTempFileDeps,
} from './image-temp-files';

let passed = 0;
let total = 0;
const ck = (name: string, ok: boolean, detail?: unknown) => {
  total++;
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    console.error(`  ✗ ${name}`, detail ?? '');
  }
};

function makeMockFs(initial: Record<string, { mtime?: number }> = {}) {
  const files = new Map<string, { mtime?: number }>(Object.entries(initial));
  const deleted: string[] = [];
  const moved: Array<[string, string]> = [];
  const cacheDir = 'file:///data/user/0/app/cache/';
  const deps: ImageTempFileDeps = {
    cacheDirectory: () => cacheDir,
    makeDirectory: async () => {},
    readDirectory: async dirUri => {
      const prefix = dirUri.replace(/\/+$/, '') + '/';
      return Array.from(files.keys())
        .filter(k => k.startsWith(prefix))
        .map(k => k.slice(prefix.length))
        .filter(name => !name.includes('/'));
    },
    getInfo: async uri => {
      const entry = files.get(uri);
      return entry ? { exists: true, modificationTime: entry.mtime } : { exists: false };
    },
    deleteFile: async uri => {
      deleted.push(uri);
      files.delete(uri);
    },
    moveFile: async (from, to) => {
      moved.push([from, to]);
      const entry = files.get(from) ?? {};
      files.delete(from);
      files.set(to, entry);
    },
  };
  return { files, deleted, moved, cacheDir, deps };
}

console.log('\n1. Managed URI allowlist safety');
{
  __resetManagedImageTempRegistryForTest();
  const managed = buildManagedTempFileUri('file:///tmp/cache/', 'jpg', 1700000000000, 'abc123');
  ck('buildManagedTempFileUri places file under anet-img-edit subdir', managed === `file:///tmp/cache/${ANNOTATOR_TEMP_SUBDIR}/anet-edit-1700000000000-abc123.jpg`);
  ck('recognizes managed subdir URI', isManagedSubdirUri(managed) && isManagedImageTempUri(managed));

  const unsafeUris = [
    'file:///storage/emulated/0/DCIM/Camera/IMG_001.jpg',
    'file:///tmp/cache/anet-img-edit/../secret.jpg',
    'ph://CC95F08C-88C3-4012-9D6D-64A413D254B3/L0/001',
    'content://media/external/images/media/42',
    'blob:http://localhost/abc',
    'https://hub.example.com/uploads/img.png',
    '',
    null,
  ];
  ck('rejects gallery, content, ph, blob, traversal, and remote URIs', unsafeUris.every(u => !isManagedImageTempUri(u as any)));

  const externalCache = 'file:///tmp/cache/ReactNative_snapshot_1.png';
  ck('unregistered arbitrary cache file is not managed', !isManagedImageTempUri(externalCache));
  registerManagedImageTempUri(externalCache);
  ck('explicitly registered native temp file becomes managed', isManagedImageTempUri(externalCache) && getRegisteredManagedImageTempUris().includes(externalCache));

  // Attempting to register non-file URIs is ignored.
  registerManagedImageTempUri('blob:http://localhost/1');
  registerManagedImageTempUri('content://media/1');
  ck('non-file URIs are never registered', !isManagedImageTempUri('blob:http://localhost/1') && !isManagedImageTempUri('content://media/1'));
}

console.log('\n2. Adopt, single cleanup, and batch cleanup');
{
  __resetManagedImageTempRegistryForTest();
  const mock = makeMockFs({
    'file:///tmp/raw-shot.png': { mtime: 100 },
    'file:///storage/DCIM/user.jpg': { mtime: 100 },
  });

  const adopted = await adoptManagedImageTempFile('file:///tmp/raw-shot.png', 'png', mock.deps);
  ck('adoptManagedImageTempFile moves native capture into anet-img-edit/', isManagedSubdirUri(adopted) && adopted.endsWith('.png') && mock.moved.length === 1 && mock.files.has(adopted) && !mock.files.has('file:///tmp/raw-shot.png'));

  const deletedUserPhoto = await cleanupManagedImageTempUri('file:///storage/DCIM/user.jpg', mock.deps);
  ck('cleanupManagedImageTempUri refuses to delete user gallery photo', !deletedUserPhoto && mock.files.has('file:///storage/DCIM/user.jpg'));

  const deletedManaged = await cleanupManagedImageTempUri(adopted, mock.deps);
  ck('cleanupManagedImageTempUri deletes managed temp file', deletedManaged && !mock.files.has(adopted));

  const m1 = buildManagedTempFileUri(mock.cacheDir, 'jpg', 1, 'a');
  const m2 = buildManagedTempFileUri(mock.cacheDir, 'png', 2, 'b');
  mock.files.set(m1, {});
  mock.files.set(m2, {});
  const count = await cleanupManagedImageTempUris([m1, m1, m2, 'file:///storage/DCIM/user.jpg', null], mock.deps);
  ck('cleanupManagedImageTempUris deduplicates and deletes only managed files', count === 2 && !mock.files.has(m1) && !mock.files.has(m2) && mock.files.has('file:///storage/DCIM/user.jpg'));
}

console.log('\n3. Editor temp session: cancel vs commit ownership');
{
  __resetManagedImageTempRegistryForTest();
  const mock = makeMockFs();
  const working = buildManagedTempFileUri(mock.cacheDir, 'jpg', 10, 'work');
  const intermediate = buildManagedTempFileUri(mock.cacheDir, 'png', 11, 'mid');
  const finalOut = buildManagedTempFileUri(mock.cacheDir, 'jpg', 12, 'final');
  mock.files.set(working, {});
  mock.files.set(intermediate, {});
  mock.files.set(finalOut, {});

  // Cancel discards everything tracked in session.
  const cancelSession = createEditorTempSession(mock.deps);
  cancelSession.track(working);
  cancelSession.track(intermediate);
  const discarded = await cancelSession.discardAll();
  ck('cancel discardAll deletes all working/intermediate files with zero leftovers', discarded === 2 && !mock.files.has(working) && !mock.files.has(intermediate) && cancelSession.size() === 0);

  // Commit keeps output for caller ownership and cleans up intermediate working copy.
  mock.files.set(working, {});
  const commitSession = createEditorTempSession(mock.deps);
  commitSession.track(working);
  commitSession.track(finalOut);
  const cleanedIntermediates = await commitSession.commitOutput(finalOut);
  ck('commitOutput deletes intermediate working copy while preserving output for caller', cleanedIntermediates === 1 && !mock.files.has(working) && mock.files.has(finalOut) && isManagedImageTempUri(finalOut));
}

console.log('\n4. Orphaned temp file purge on cold start / mount');
{
  __resetManagedImageTempRegistryForTest();
  const mock = makeMockFs();
  const oldOrphan = buildManagedTempFileUri(mock.cacheDir, 'jpg', 1, 'old');
  const activeDraft = buildManagedTempFileUri(mock.cacheDir, 'jpg', 2, 'active');
  const freshFile = buildManagedTempFileUri(mock.cacheDir, 'png', 3, 'fresh');
  mock.files.set(oldOrphan, { mtime: 1000 });
  mock.files.set(activeDraft, { mtime: 1000 });
  mock.files.set(freshFile, { mtime: 1995 });

  const purged = await purgeOrphanedImageTempFiles({
    keepUris: new Set([activeDraft]),
    maxAgeMs: 60_000,
    now: 2000 * 1000,
    deps: mock.deps,
  });
  ck(
    'purgeOrphanedImageTempFiles removes stale orphan, preserves activeDraft in keepUris, and preserves fresh file',
    purged === 1 && !mock.files.has(oldOrphan) && mock.files.has(activeDraft) && mock.files.has(freshFile),
  );
}

console.log('\n5. Privacy invariant: zero console path logging');
{
  const tempSrc = readFileSync(new URL('./image-temp-files.ts', import.meta.url), 'utf8');
  const limitsSrc = readFileSync(new URL('./image-editor-limits.ts', import.meta.url), 'utf8');
  ck('temp-files and limits modules contain zero console.* calls', !/\bconsole\./.test(tempSrc) && !/\bconsole\./.test(limitsSrc));
}

console.log(`\nimage temp files: ${passed}/${total} checks passed`);
if (passed !== total) process.exit(1);
