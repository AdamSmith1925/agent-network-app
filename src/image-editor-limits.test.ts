// #94 (PR 1) — Unit tests for large-image OOM guard, downsampling planner, and native export sizing.
import {
  IMAGE_EDIT_EXPORT_MAX_EDGE,
  IMAGE_EDIT_HARD_MAX_BYTES,
  IMAGE_EDIT_HARD_MAX_EDGE,
  IMAGE_EDIT_SOFT_MAX_BYTES,
  IMAGE_EDIT_SOFT_MAX_EDGE,
  IMAGE_EDIT_WORKING_MAX_EDGE,
  computeNativeExportSize,
  evaluateImageEditGuard,
  fitDimensionsWithinEdge,
} from './image-editor-limits';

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

console.log('\n1. evaluateImageEditGuard thresholds');
{
  ck('normal photo (3MB, 4000x3000) is ok', evaluateImageEditGuard({ width: 4000, height: 3000, fileSize: 3 * 1024 * 1024 }).kind === 'ok');
  ck('missing/unknown metadata is ok (fail-open to probe)', evaluateImageEditGuard({}).kind === 'ok' && evaluateImageEditGuard(null).kind === 'ok');

  // Soft downsample >= 10 MB
  const bigBytes = evaluateImageEditGuard({ width: 4000, height: 3000, fileSize: IMAGE_EDIT_SOFT_MAX_BYTES });
  ck(
    '10MB image triggers working-copy downsample preserving 4:3 aspect',
    bigBytes.kind === 'downsample'
      && bigBytes.reason === 'large_bytes'
      && bigBytes.targetMaxEdge === IMAGE_EDIT_WORKING_MAX_EDGE
      && bigBytes.targetWidth === 2048
      && bigBytes.targetHeight === 1536
      && bigBytes.noticeKey === 'annotator.limit.downsampled',
    bigBytes,
  );

  // Soft downsample >= 8000 px long edge (portrait)
  const bigEdge = evaluateImageEditGuard({ width: 4000, height: IMAGE_EDIT_SOFT_MAX_EDGE, fileSize: 4 * 1024 * 1024 });
  ck(
    '8000px portrait image triggers working-copy downsample preserving 1:2 aspect',
    bigEdge.kind === 'downsample'
      && bigEdge.reason === 'large_dimensions'
      && bigEdge.targetWidth === 1024
      && bigEdge.targetHeight === 2048,
    bigEdge,
  );

  // 10MB image without known dimensions still requests downsample with targetMaxEdge
  const bigBytesNoDim = evaluateImageEditGuard({ fileSize: 12 * 1024 * 1024 });
  ck(
    '12MB image with unknown dimensions requests downsample by maxEdge',
    bigBytesNoDim.kind === 'downsample' && bigBytesNoDim.targetMaxEdge === IMAGE_EDIT_WORKING_MAX_EDGE && bigBytesNoDim.targetWidth === undefined,
    bigBytesNoDim,
  );

  // Hard reject > 50 MB
  const hugeBytes = evaluateImageEditGuard({ width: 4000, height: 3000, fileSize: IMAGE_EDIT_HARD_MAX_BYTES + 1 });
  ck(
    '>50MB image rejected before decode to prevent OOM',
    hugeBytes.kind === 'reject' && hugeBytes.reason === 'exceeds_max_bytes' && hugeBytes.errorKey === 'annotator.limit.tooLargeBytes',
    hugeBytes,
  );

  // Hard reject > 16000 px long edge
  const hugeEdge = evaluateImageEditGuard({ width: IMAGE_EDIT_HARD_MAX_EDGE + 1, height: 1000, fileSize: 5 * 1024 * 1024 });
  ck(
    '>16000px wide image rejected before decode',
    hugeEdge.kind === 'reject' && hugeEdge.reason === 'exceeds_max_dimensions' && hugeEdge.errorKey === 'annotator.limit.tooLargeDimensions',
    hugeEdge,
  );

  // Hard reject > 64 MP (e.g. 9000x9000 = 81 MP)
  const hugePixels = evaluateImageEditGuard({ width: 9000, height: 9000, fileSize: 8 * 1024 * 1024 });
  ck(
    '81MP image (>64MP) rejected before decode',
    hugePixels.kind === 'reject' && hugePixels.reason === 'exceeds_max_pixels' && hugePixels.errorKey === 'annotator.limit.tooLargePixels',
    hugePixels,
  );
}

console.log('\n2. fitDimensionsWithinEdge & computeNativeExportSize');
{
  const small = fitDimensionsWithinEdge({ width: 800, height: 600 }, 2048);
  ck('never upscales images smaller than maxEdge', small.width === 800 && small.height === 600);

  const down = fitDimensionsWithinEdge({ width: 4032, height: 3024 }, 2048);
  ck('downscales 4032x3024 to 2048x1536', down.width === 2048 && down.height === 1536, down);

  const hiResExport = computeNativeExportSize({ width: 4000, height: 3000 }, { width: 390, height: 292 });
  ck(
    'native export targets 2048x1536 instead of 390pt phone stage width',
    hiResExport.width === IMAGE_EDIT_EXPORT_MAX_EDGE && hiResExport.height === 1536,
    hiResExport,
  );

  const fallbackExport = computeNativeExportSize(null, { width: 390, height: 520 });
  ck('falls back to stage dimensions when natural size is unavailable', fallbackExport.width === 390 && fallbackExport.height === 520);
}

console.log(`\nimage editor limits: ${passed}/${total} checks passed`);
if (passed !== total) process.exit(1);
