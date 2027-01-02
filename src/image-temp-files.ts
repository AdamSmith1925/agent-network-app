// #94 (PR 1) — Managed local temp-file lifecycle & orphan recovery for image editing.
//
// Security & privacy invariants:
//   - Only ever touches local `file://` URIs inside our dedicated cache subdirectory
//     (`anet-img-edit/`) or URIs explicitly registered in-session via `registerManagedImageTempUri`.
//   - Never deletes user gallery photos (`ph://`, `content://`, `/DCIM/`, etc.) or remote URLs.
//   - Never logs image contents or local filesystem paths.
//   - Pure dependency injection (`ImageTempFileDeps`) so Node/Bun unit tests verify every branch
//     without needing an Expo native runtime; default adapter lazily imports `expo-file-system/legacy`.

export const ANNOTATOR_TEMP_SUBDIR = 'anet-img-edit';
export const ANNOTATOR_TEMP_PREFIX = 'anet-edit-';

export interface TempFileInfo {
  exists: boolean;
  modificationTime?: number;
}

export interface ImageTempFileDeps {
  cacheDirectory: () => string | null;
  makeDirectory: (dirUri: string) => Promise<void>;
  readDirectory: (dirUri: string) => Promise<string[]>;
  getInfo: (uri: string) => Promise<TempFileInfo>;
  deleteFile: (uri: string) => Promise<void>;
  moveFile?: (from: string, to: string) => Promise<void>;
  copyFile?: (from: string, to: string) => Promise<void>;
}

const registeredTempUris = new Set<string>();

function normalizeUri(uri: string | null | undefined): string {
  return typeof uri === 'string' ? uri.trim() : '';
}

function isLocalFileUri(uri: string): boolean {
  return /^file:\/\//i.test(uri);
}

function joinDir(base: string, segment: string): string {
  const cleanBase = base.replace(/\/+$/, '');
  const cleanSeg = segment.replace(/^\/+/, '');
  return `${cleanBase}/${cleanSeg}`;
}

/** True when `uri` points to a local file inside our dedicated `anet-img-edit/` subdir. */
export function isManagedSubdirUri(uri: string | null | undefined): boolean {
  const normalized = normalizeUri(uri);
  if (!isLocalFileUri(normalized)) return false;
  const pathPart = normalized.split(/[?#]/)[0] ?? '';
  if (pathPart.includes('..')) return false;
  return new RegExp(`/${ANNOTATOR_TEMP_SUBDIR}/[^/]+$`).test(pathPart);
}

/**
 * True when `uri` is safe for the editor cleanup helpers to delete:
 * either inside `anet-img-edit/` or explicitly registered in memory as an editor temp artifact.
 */
export function isManagedImageTempUri(uri: string | null | undefined): boolean {
  const normalized = normalizeUri(uri);
  if (!isLocalFileUri(normalized)) return false;
  return registeredTempUris.has(normalized) || isManagedSubdirUri(normalized);
}

/** Register a local `file://` temp artifact created by native image manipulation/capture. */
export function registerManagedImageTempUri(uri: string | null | undefined): void {
  const normalized = normalizeUri(uri);
  if (!isLocalFileUri(normalized)) return;
  registeredTempUris.add(normalized);
}

/** Unregister a temp URI from the in-memory tracking set without deleting it on disk. */
export function unregisterManagedImageTempUri(uri: string | null | undefined): void {
  const normalized = normalizeUri(uri);
  if (!normalized) return;
  registeredTempUris.delete(normalized);
}

/** Snapshot of currently registered managed temp URIs (for diagnostics/tests). */
export function getRegisteredManagedImageTempUris(): string[] {
  return Array.from(registeredTempUris);
}

/** Reset in-memory registry (test-only helper). */
export function __resetManagedImageTempRegistryForTest(): void {
  registeredTempUris.clear();
}

/** Build a deterministic-format unique temp file URI inside `<cacheDir>/anet-img-edit/`. */
export function buildManagedTempFileUri(
  cacheDir: string,
  ext: 'png' | 'jpg' = 'jpg',
  now: number = Date.now(),
  rand?: string,
): string {
  const suffix = rand ?? Math.random().toString(36).slice(2, 10);
  const safeExt = ext === 'png' ? 'png' : 'jpg';
  return joinDir(joinDir(cacheDir, ANNOTATOR_TEMP_SUBDIR), `${ANNOTATOR_TEMP_PREFIX}${now}-${suffix}.${safeExt}`);
}

let cachedDefaultDeps: ImageTempFileDeps | null = null;

async function resolveDefaultDeps(): Promise<ImageTempFileDeps | null> {
  if (cachedDefaultDeps) return cachedDefaultDeps;
  try {
    const fs = await import('expo-file-system/legacy');
    if (!fs || typeof fs.deleteAsync !== 'function') return null;
    cachedDefaultDeps = {
      cacheDirectory: () => (typeof fs.cacheDirectory === 'string' && fs.cacheDirectory ? fs.cacheDirectory : null),
      makeDirectory: async dirUri => {
        await fs.makeDirectoryAsync(dirUri, { intermediates: true });
      },
      readDirectory: async dirUri => fs.readDirectoryAsync(dirUri),
      getInfo: async uri => {
        const info = await fs.getInfoAsync(uri);
        return {
          exists: !!info?.exists,
          modificationTime: typeof (info as any)?.modificationTime === 'number'
            ? (info as any).modificationTime
            : undefined,
        };
      },
      deleteFile: async uri => {
        await fs.deleteAsync(uri, { idempotent: true });
      },
      moveFile: async (from, to) => {
        await fs.moveAsync({ from, to });
      },
      copyFile: async (from, to) => {
        await fs.copyAsync({ from, to });
      },
    };
    return cachedDefaultDeps;
  } catch {
    return null;
  }
}

/**
 * Relocate (or register in-place as fallback) a native temp file into `<cacheDir>/anet-img-edit/`
 * so orphan recovery can safely clean it up even if the process is killed before exit.
 */
export async function adoptManagedImageTempFile(
  sourceUri: string,
  ext: 'png' | 'jpg' = 'jpg',
  deps?: ImageTempFileDeps,
): Promise<string> {
  const normalized = normalizeUri(sourceUri);
  if (!isLocalFileUri(normalized)) return normalized;
  if (isManagedSubdirUri(normalized)) {
    registerManagedImageTempUri(normalized);
    return normalized;
  }
  const runtime = deps ?? (await resolveDefaultDeps());
  const cacheDir = runtime?.cacheDirectory();
  if (!runtime || !cacheDir || !isLocalFileUri(cacheDir)) {
    registerManagedImageTempUri(normalized);
    return normalized;
  }
  const managedDir = joinDir(cacheDir, ANNOTATOR_TEMP_SUBDIR);
  const destUri = buildManagedTempFileUri(cacheDir, ext);
  try {
    await runtime.makeDirectory(managedDir);
    if (runtime.moveFile) {
      await runtime.moveFile(normalized, destUri);
      registerManagedImageTempUri(destUri);
      unregisterManagedImageTempUri(normalized);
      return destUri;
    }
    if (runtime.copyFile) {
      await runtime.copyFile(normalized, destUri);
      registerManagedImageTempUri(destUri);
      try {
        await runtime.deleteFile(normalized);
      } catch {}
      unregisterManagedImageTempUri(normalized);
      return destUri;
    }
  } catch {
    // Fall back to registering the original native temp URI so in-session cleanup still deletes it.
  }
  registerManagedImageTempUri(normalized);
  return normalized;
}

/**
 * Delete a single managed temp file if (and only if) `isManagedImageTempUri(uri)` is true.
 * Always idempotent, never throws, and never logs paths.
 */
export async function cleanupManagedImageTempUri(
  uri: string | null | undefined,
  deps?: ImageTempFileDeps,
): Promise<boolean> {
  const normalized = normalizeUri(uri);
  if (!normalized || !isManagedImageTempUri(normalized)) return false;
  unregisterManagedImageTempUri(normalized);
  const runtime = deps ?? (await resolveDefaultDeps());
  if (!runtime) return false;
  try {
    await runtime.deleteFile(normalized);
    return true;
  } catch {
    return false;
  }
}

/** Batch-delete managed temp files, returning the count of deleted entries. */
export async function cleanupManagedImageTempUris(
  uris: readonly (string | null | undefined)[],
  deps?: ImageTempFileDeps,
): Promise<number> {
  let deleted = 0;
  const seen = new Set<string>();
  for (const raw of uris) {
    const normalized = normalizeUri(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    if (await cleanupManagedImageTempUri(normalized, deps)) {
      deleted++;
    }
  }
  return deleted;
}

export interface PurgeOrphanedOptions {
  /** Active draft URIs to preserve (never deleted even if inside `anet-img-edit/`). */
  keepUris?: ReadonlySet<string>;
  /** Only delete files older than this age in ms (default 0 = purge all non-kept files on startup). */
  maxAgeMs?: number;
  now?: number;
  deps?: ImageTempFileDeps;
}

/**
 * Sweep `<cacheDir>/anet-img-edit/` on app startup or chat mount to remove orphaned temp files
 * left behind by OS process kills or crashes. Never touches URIs in `keepUris`.
 */
export async function purgeOrphanedImageTempFiles(options: PurgeOrphanedOptions = {}): Promise<number> {
  const runtime = options.deps ?? (await resolveDefaultDeps());
  const cacheDir = runtime?.cacheDirectory();
  if (!runtime || !cacheDir || !isLocalFileUri(cacheDir)) return 0;

  const managedDir = joinDir(cacheDir, ANNOTATOR_TEMP_SUBDIR);
  const keep = options.keepUris ?? new Set<string>();
  const maxAgeMs = typeof options.maxAgeMs === 'number' && options.maxAgeMs > 0 ? options.maxAgeMs : 0;
  const nowSec = (options.now ?? Date.now()) / 1000;

  let entries: string[];
  try {
    entries = await runtime.readDirectory(managedDir);
  } catch {
    return 0;
  }

  let deleted = 0;
  for (const entry of entries) {
    if (!entry || entry.includes('/') || entry.includes('..')) continue;
    const fileUri = joinDir(managedDir, entry);
    if (keep.has(fileUri)) continue;
    if (maxAgeMs > 0) {
      try {
        const info = await runtime.getInfo(fileUri);
        if (!info.exists) continue;
        if (typeof info.modificationTime === 'number' && (nowSec - info.modificationTime) * 1000 < maxAgeMs) {
          continue;
        }
      } catch {
        continue;
      }
    }
    try {
      await runtime.deleteFile(fileUri);
      unregisterManagedImageTempUri(fileUri);
      deleted++;
    } catch {
      // Best-effort cleanup; ignore single-file failures without logging paths.
    }
  }
  return deleted;
}

/**
 * Per-editor-modal session tracker guaranteeing zero leaked temp files:
 * - `track(uri)`: records working/intermediate temp files created during editing.
 * - `commitOutput(outputUri)`: registers `outputUri` for caller ownership and deletes all other
 *   intermediate/working temp files from this session.
 * - `discardAll()`: deletes every temp file created during this session (Cancel / Error / Unmount).
 */
export function createEditorTempSession(deps?: ImageTempFileDeps) {
  const sessionUris = new Set<string>();
  return {
    track(uri: string | null | undefined): void {
      const normalized = normalizeUri(uri);
      if (!isLocalFileUri(normalized)) return;
      registerManagedImageTempUri(normalized);
      sessionUris.add(normalized);
    },
    async commitOutput(outputUri: string | null | undefined): Promise<number> {
      const kept = normalizeUri(outputUri);
      if (isLocalFileUri(kept)) {
        registerManagedImageTempUri(kept);
      }
      const toDelete = Array.from(sessionUris).filter(u => u !== kept);
      sessionUris.clear();
      return cleanupManagedImageTempUris(toDelete, deps);
    },
    async discardAll(): Promise<number> {
      const toDelete = Array.from(sessionUris);
      sessionUris.clear();
      return cleanupManagedImageTempUris(toDelete, deps);
    },
    size(): number {
      return sessionUris.size;
    },
  };
}
