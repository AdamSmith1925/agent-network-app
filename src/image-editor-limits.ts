// #94 (PR 1) — Pure large-image OOM guard, downsampling planner, and native export
// resolution calculator for ImageAnnotatorModal (zero RN / Expo / DOM dependencies).
import type { Size2D } from './image-annotator-model';

/** Soft thresholds: images at or above these limits are downsampled to a working copy before editing. */
export const IMAGE_EDIT_SOFT_MAX_BYTES = 10 * 1024 * 1024; // 10 MiB
export const IMAGE_EDIT_SOFT_MAX_EDGE = 8000; // 8000 px

/** Hard thresholds: images above these limits are rejected before decoding to prevent OOM crashes. */
export const IMAGE_EDIT_HARD_MAX_BYTES = 50 * 1024 * 1024; // 50 MiB
export const IMAGE_EDIT_HARD_MAX_EDGE = 16000; // 16000 px
export const IMAGE_EDIT_HARD_MAX_PIXELS = 64_000_000; // 64 MP

/** Safe working-copy & high-res native export ceiling (matches image-draft COMPRESS_MAX_EDGE). */
export const IMAGE_EDIT_WORKING_MAX_EDGE = 2048;
export const IMAGE_EDIT_EXPORT_MAX_EDGE = 2048;
export const IMAGE_EDIT_JPEG_QUALITY = 0.92;

export type ImageEditRejectReason =
  | 'exceeds_max_bytes'
  | 'exceeds_max_dimensions'
  | 'exceeds_max_pixels';

export type ImageEditDownsampleReason = 'large_bytes' | 'large_dimensions';

export type ImageEditGuardDecision =
  | { kind: 'ok' }
  | {
      kind: 'downsample';
      reason: ImageEditDownsampleReason;
      targetMaxEdge: number;
      targetWidth?: number;
      targetHeight?: number;
      noticeKey: 'annotator.limit.downsampled';
    }
  | {
      kind: 'reject';
      reason: ImageEditRejectReason;
      errorKey:
        | 'annotator.limit.tooLargeBytes'
        | 'annotator.limit.tooLargeDimensions'
        | 'annotator.limit.tooLargePixels';
    };

export interface ImageEditMeta {
  width?: number | null;
  height?: number | null;
  fileSize?: number | null;
}

const positiveFinite = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;

/** Compute aspect-preserving target dimensions capped to `maxEdge` without upscaling. */
export function fitDimensionsWithinEdge(size: Size2D, maxEdge: number): Size2D {
  const w = Math.max(1, Math.round(size.width));
  const h = Math.max(1, Math.round(size.height));
  const cap = Math.max(1, Math.round(maxEdge));
  const longest = Math.max(w, h);
  if (longest <= cap) return { width: w, height: h };
  const scale = cap / longest;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/**
 * Evaluate whether an image can be edited directly, should first be downsampled to a
 * bounded working copy (`>= 10 MB` or `long edge >= 8000 px`), or must be rejected to
 * prevent native OOM (`> 50 MB`, `long edge > 16000 px`, or `> 64 MP`).
 */
export function evaluateImageEditGuard(meta: ImageEditMeta | null | undefined): ImageEditGuardDecision {
  const bytes = positiveFinite(meta?.fileSize);
  const w = positiveFinite(meta?.width);
  const h = positiveFinite(meta?.height);
  const longest = w && h ? Math.max(w, h) : null;
  const pixels = w && h ? w * h : null;

  if (bytes !== null && bytes > IMAGE_EDIT_HARD_MAX_BYTES) {
    return {
      kind: 'reject',
      reason: 'exceeds_max_bytes',
      errorKey: 'annotator.limit.tooLargeBytes',
    };
  }
  if (longest !== null && longest > IMAGE_EDIT_HARD_MAX_EDGE) {
    return {
      kind: 'reject',
      reason: 'exceeds_max_dimensions',
      errorKey: 'annotator.limit.tooLargeDimensions',
    };
  }
  if (pixels !== null && pixels > IMAGE_EDIT_HARD_MAX_PIXELS) {
    return {
      kind: 'reject',
      reason: 'exceeds_max_pixels',
      errorKey: 'annotator.limit.tooLargePixels',
    };
  }

  if (longest !== null && longest >= IMAGE_EDIT_SOFT_MAX_EDGE) {
    const fitted = fitDimensionsWithinEdge({ width: w!, height: h! }, IMAGE_EDIT_WORKING_MAX_EDGE);
    return {
      kind: 'downsample',
      reason: 'large_dimensions',
      targetMaxEdge: IMAGE_EDIT_WORKING_MAX_EDGE,
      targetWidth: fitted.width,
      targetHeight: fitted.height,
      noticeKey: 'annotator.limit.downsampled',
    };
  }
  if (bytes !== null && bytes >= IMAGE_EDIT_SOFT_MAX_BYTES) {
    const fitted = w && h ? fitDimensionsWithinEdge({ width: w, height: h }, IMAGE_EDIT_WORKING_MAX_EDGE) : null;
    return {
      kind: 'downsample',
      reason: 'large_bytes',
      targetMaxEdge: IMAGE_EDIT_WORKING_MAX_EDGE,
      ...(fitted ? { targetWidth: fitted.width, targetHeight: fitted.height } : {}),
      noticeKey: 'annotator.limit.downsampled',
    };
  }

  return { kind: 'ok' };
}

/**
 * Compute optimal native export pixel dimensions for `captureRef` when strokes/annotations
 * are composited over an image. Preserves high fidelity up to `min(naturalLongEdge, maxEdge)`
 * instead of collapsing to the phone's 390pt logical preview width, while keeping memory safe.
 */
export function computeNativeExportSize(
  naturalSize: Size2D | null | undefined,
  fallbackStageSize: Size2D,
  maxEdge: number = IMAGE_EDIT_EXPORT_MAX_EDGE,
): Size2D {
  const natW = positiveFinite(naturalSize?.width);
  const natH = positiveFinite(naturalSize?.height);
  if (natW && natH) {
    return fitDimensionsWithinEdge({ width: natW, height: natH }, maxEdge);
  }
  const stageW = positiveFinite(fallbackStageSize.width) ?? 1;
  const stageH = positiveFinite(fallbackStageSize.height) ?? 1;
  return fitDimensionsWithinEdge({ width: stageW, height: stageH }, maxEdge);
}
