// #6147 (PR 2) — Cross-platform image annotator modal (Web / Tauri Desktop / iOS / Android).
//
// Zero new native dependencies:
//   - Live vector overlay via `react-native-svg` using the exact geometry helpers from
//     `src/image-annotator-model.ts` (`pointsToSvgPath`, `computeArrowGeometry`,
//     `normalizeRect`, `computeMosaicCells`).
//   - Web / Tauri Desktop export composites onto an offscreen `<canvas>` at full natural
//     resolution via `exportAnnotatedImageWeb` (`renderAnnotationsToCanvas` with real pixel
//     averaging for mosaic blocks).
//   - iOS / Android native export captures ONLY the exact `containRect` `<View>` wrapping
//     `<Image>` + `<Svg>` (no black letterbox bars) via dynamic `react-native-view-shot`.
//   - Every SVG/Canvas color passes through `sanitizeAnnotatorColor` (`ANNOTATOR_COLORS`
//     strict allowlist) before rendering.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path, Polygon, Rect } from 'react-native-svg';
import * as FileSystem from 'expo-file-system/legacy';
import AlbumPreview, { AlbumSelection, type AlbumControls, type SelectionControls } from './AlbumPreview';
import { Text } from './ui-text';
import { Ionicons } from './icons';
import { useTranslation } from './i18n-react';
import { useModalSafePadding } from './safe-area-runtime';
import { useEdgeSwipeBackBlock } from './edge-swipe-back-store';
import { isHarmonyShell, registerHarmonyBackHandler } from './harmony-bridge';
import { colors, onThemeChange, radius, spacing, themeMode, type as typeScale, weight } from './theme';
import type { PickedImage } from './attach';
import {
  ANNOTATOR_COLORS,
  ANNOTATOR_STROKE_SIZES,
  ANNOTATOR_TOOLS,
  CROP_ASPECT_PRESETS,
  MOSAIC_FALLBACK_COLORS,
  beginStroke,
  canRedo,
  canUndo,
  cancelStroke,
  clearAll,
  commitStroke,
  computeArrowGeometry,
  computeEllipseGeometry,
  computeMosaicCells,
  createAnnotatorState,
  getRenderableAnnotations,
  hasAnnotations,
  hasCrop,
  hasEdits,
  hasRotation,
  isPointInContainRect,
  moveStroke,
  normalizeRect,
  pointsToSvgPath,
  redo,
  resetCrop,
  resolvePixelCropRect,
  resolveStrokeWidthPx,
  rotate90,
  rotatedDimensions,
  setColor,
  setCropAspect,
  setStrokeSize,
  setTool,
  undo,
  viewportToNormalized,
  type AnnotationItem,
  type AnnotatorColor,
  type AnnotatorState,
  type AnnotatorStrokeSize,
  type AnnotatorTool,
  type CropAspectPreset,
  type ImageRotationDeg,
  type NormalizedRect,
  type Size2D,
  type ViewportRect,
} from './image-annotator-model';
import {
  buildNativeAnnotatedDraft,
  buildWebAnnotatedDraft,
  computeAnnotatorStageBox,
  exportAnnotatedImageWeb,
  resolveAnnotatorKeyAction,
  resolveAnnotatorPrimaryAction,
  sanitizeAnnotatorColor,
  shouldExportAnnotatedImage,
  type AnnotatorModalMode,
} from './image-annotator-ui-model';
import {
  IMAGE_EDIT_EXPORT_MAX_EDGE,
  IMAGE_EDIT_JPEG_QUALITY,
  IMAGE_EDIT_WORKING_MAX_EDGE,
  computeNativeExportSize,
  evaluateImageEditGuard,
  fitDimensionsWithinEdge,
} from './image-editor-limits';
import {
  adoptManagedImageTempFile,
  cleanupManagedImageTempUri,
  createEditorTempSession,
} from './image-temp-files';

export interface ImageAnnotatorModalProps {
  selection?: SelectionControls;
  preview?: AlbumControls;
  image: PickedImage | null;
  onClose: () => void;
  onSave: (originalUri: string, annotated: PickedImage) => void;
  /** Optional mobile WeChat-style pre-send entry mode (`'presend'`); defaults to `'draft'`. */
  mode?: AnnotatorModalMode;
  /** Optional custom label for the primary action button (defaults to Send in presend, Done in draft). */
  primaryActionLabel?: string;
  /** Invoked in `'presend'` mode when user taps Send (original untouched when `edited === false`). */
  onSend?: (originalUri: string, result: PickedImage, edited: boolean) => void;
}

const TOOL_META: Readonly<Record<AnnotatorTool, { icon: 'brush-outline' | 'arrow-up-outline' | 'square-outline' | 'ellipse-outline' | 'grid-outline' | 'crop-outline'; labelKey: string }>> = {
  pen: { icon: 'brush-outline', labelKey: 'annotator.tool.pen' },
  arrow: { icon: 'arrow-up-outline', labelKey: 'annotator.tool.arrow' },
  rect: { icon: 'square-outline', labelKey: 'annotator.tool.rect' },
  ellipse: { icon: 'ellipse-outline', labelKey: 'annotator.tool.ellipse' },
  mosaic: { icon: 'grid-outline', labelKey: 'annotator.tool.mosaic' },
  crop: { icon: 'crop-outline', labelKey: 'annotator.tool.crop' },
};

const SIZE_DOT_PX: Readonly<Record<AnnotatorStrokeSize, number>> = {
  thin: 6,
  medium: 10,
  thick: 15,
};

const SIZE_LABEL_KEY: Readonly<Record<AnnotatorStrokeSize, string>> = {
  thin: 'annotator.size.thin',
  medium: 'annotator.size.medium',
  thick: 'annotator.size.thick',
};

const COLOR_LABEL_KEY: Readonly<Record<AnnotatorColor, string>> = {
  '#EF4444': 'annotator.color.red',
  '#F59E0B': 'annotator.color.amber',
  '#22C55E': 'annotator.color.green',
  '#3B82F6': 'annotator.color.blue',
  '#FFFFFF': 'annotator.color.white',
};

const makeStyles = () => {
  const dark = themeMode() === 'dark';
  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.bg,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.card,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      minHeight: 52,
      gap: spacing.sm,
    },
    topSide: {
      flexDirection: 'row',
      alignItems: 'center',
      minWidth: 64,
    },
    topSideRight: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      minWidth: 64,
    },
    topCenter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
    },
    textBtn: {
      minHeight: 44,
      minWidth: 44,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.control,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textBtnPressed: {
      backgroundColor: colors.rowHover,
    },
    cancelText: {
      color: colors.text,
      fontSize: typeScale.body,
      fontWeight: weight.medium,
    },
    doneBtn: {
      minHeight: 36,
      minWidth: 64,
      paddingHorizontal: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
    },
    doneBtnDisabled: {
      opacity: 0.6,
    },
    doneText: {
      color: colors.onAccent,
      fontSize: typeScale.body,
      fontWeight: weight.strong,
    },
    iconBtn: {
      width: 44,
      height: 44,
      borderRadius: radius.control,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconBtnPressed: {
      backgroundColor: colors.rowHover,
    },
    iconBtnDisabled: {
      opacity: 0.35,
    },
    stageWrap: {
      flex: 1,
      backgroundColor: dark ? colors.bg : colors.subtleFill,
      overflow: 'hidden',
      position: 'relative',
    },
    stageLoading: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: 'center',
      justifyContent: 'center',
    },
    hiddenProbe: {
      position: 'absolute',
      width: 1,
      height: 1,
      opacity: 0,
    },
    dock: {
      backgroundColor: colors.card,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      alignItems: 'center',
    },
    dockInner: {
      width: '100%',
      maxWidth: 640,
      gap: spacing.xs,
    },
    errorBanner: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: radius.item,
      backgroundColor: colors.tonalBg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.failed,
      marginBottom: spacing.xs,
    },
    errorText: {
      color: colors.failed,
      fontSize: typeScale.small,
      textAlign: 'center',
    },
    noticeBanner: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: radius.item,
      backgroundColor: colors.tonalBg,
      marginBottom: spacing.xs,
    },
    noticeText: {
      color: colors.textSecondary,
      fontSize: typeScale.caption,
      textAlign: 'center',
    },
    blockedWrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.xl,
      gap: spacing.md,
    },
    blockedText: {
      color: colors.text,
      fontSize: typeScale.body,
      textAlign: 'center',
      lineHeight: 22,
    },
    preparingText: {
      color: colors.textSecondary,
      fontSize: typeScale.small,
      marginTop: spacing.sm,
    },
    subRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      flexWrap: 'wrap',
      gap: spacing.xs,
      minHeight: 44,
    },
    swatchGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
    },
    swatchHit: {
      width: 44,
      height: 44,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    swatchRing: {
      width: 28,
      height: 28,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: 'transparent',
    },
    swatchRingOn: {
      borderColor: colors.accent,
    },
    swatchDot: {
      width: 20,
      height: 20,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    subDivider: {
      width: StyleSheet.hairlineWidth,
      height: 22,
      backgroundColor: colors.border,
      marginHorizontal: spacing.xs,
    },
    sizeGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
    },
    sizeHit: {
      width: 44,
      height: 44,
      borderRadius: radius.control,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sizeHitOn: {
      backgroundColor: colors.tonalBg,
    },
    sizeDot: {
      borderRadius: radius.pill,
      backgroundColor: colors.textSecondary,
    },
    sizeDotOn: {
      backgroundColor: colors.accent,
    },
    cropBar: {
      width: '100%',
      paddingHorizontal: spacing.xs,
      gap: spacing.xs,
    },
    aspectScroll: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingVertical: 2,
    },
    aspectPill: {
      minHeight: 32,
      minWidth: 44,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.pill,
      backgroundColor: colors.subtleFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    aspectPillOn: {
      backgroundColor: colors.tonalBg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.accent,
    },
    aspectPillText: {
      color: colors.textSecondary,
      fontSize: typeScale.caption,
      fontWeight: weight.medium,
    },
    aspectPillTextOn: {
      color: colors.accent,
      fontWeight: weight.strong,
    },
    cropActionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      minHeight: 40,
    },
    cropHintText: {
      flex: 1,
      color: colors.textSecondary,
      fontSize: typeScale.small,
    },
    cropActionBtns: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    cropResetBtn: {
      minHeight: 34,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.pill,
      backgroundColor: colors.tonalBg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
    },
    cropResetBtnDisabled: {
      opacity: 0.4,
    },
    cropResetText: {
      color: colors.accent,
      fontSize: typeScale.small,
      fontWeight: weight.strong,
    },
    toolRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.xs,
    },
    toolBtn: {
      flex: 1,
      minHeight: 48,
      borderRadius: radius.control,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.xs,
      gap: 2,
    },
    toolBtnOn: {
      backgroundColor: colors.tonalBg,
    },
    toolBtnPressed: {
      backgroundColor: colors.rowHover,
    },
    toolLabel: {
      fontSize: typeScale.caption,
      color: colors.textSecondary,
      fontWeight: weight.medium,
    },
    toolLabelOn: {
      color: colors.accent,
      fontWeight: weight.strong,
    },
  });
};

type AnnotatorStyles = ReturnType<typeof makeStyles>;

function useAnnotatorStyles(): AnnotatorStyles {
  const [v, setV] = useState(0);
  useEffect(() => onThemeChange(() => setV(n => n + 1)), []);
  return useMemo(makeStyles, [v]);
}

function waitAnimationFrames(count = 2): Promise<void> {
  return new Promise(resolve => {
    const raf = (globalThis as any).requestAnimationFrame as ((cb: () => void) => void) | undefined;
    if (!raf) {
      setTimeout(resolve, 32);
      return;
    }
    let left = count;
    const step = () => {
      left -= 1;
      if (left <= 0) resolve();
      else raf(step);
    };
    raf(step);
  });
}

function renderAnnotationSvgItem(
  item: AnnotationItem,
  width: number,
  height: number,
  mosaicOpaque: boolean,
) {
  if (width <= 0 || height <= 0) return null;

  if (item.tool === 'mosaic') {
    const cells = computeMosaicCells(item.points, width, height, item.size);
    if (!cells.length) return null;
    const fillOpacity = mosaicOpaque ? 1 : 0.85;
    return (
      <G key={item.id}>
        {cells.map(cell => (
          <Rect
            key={`${cell.col}:${cell.row}`}
            x={cell.x}
            y={cell.y}
            width={cell.w}
            height={cell.h}
            fill={MOSAIC_FALLBACK_COLORS[(cell.col + cell.row) % 2]}
            fillOpacity={fillOpacity}
          />
        ))}
      </G>
    );
  }

  // Strictly constrain rendered stroke/fill color to ANNOTATOR_COLORS allowlist.
  const safeColor = sanitizeAnnotatorColor(item.color);
  const strokePx = resolveStrokeWidthPx(item.size, width, height);

  if (item.tool === 'pen') {
    if (item.points.length === 0) return null;
    if (item.points.length === 1) {
      const p = item.points[0];
      return (
        <Circle
          key={item.id}
          cx={p.x * width}
          cy={p.y * height}
          r={strokePx / 2}
          fill={safeColor}
        />
      );
    }
    const d = pointsToSvgPath(item.points, width, height);
    if (!d) return null;
    return (
      <Path
        key={item.id}
        d={d}
        stroke={safeColor}
        strokeWidth={strokePx}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    );
  }

  if (item.tool === 'arrow') {
    const geom = computeArrowGeometry(item.start, item.end, width, height, strokePx);
    if (!geom.valid) return null;
    const pts = `${geom.tip.x},${geom.tip.y} ${geom.leftWing.x},${geom.leftWing.y} ${geom.rightWing.x},${geom.rightWing.y}`;
    return (
      <G key={item.id}>
        <Line
          x1={geom.start.x}
          y1={geom.start.y}
          x2={geom.shaftEnd.x}
          y2={geom.shaftEnd.y}
          stroke={safeColor}
          strokeWidth={strokePx}
          strokeLinecap="round"
        />
        <Polygon points={pts} fill={safeColor} />
      </G>
    );
  }

  if (item.tool === 'ellipse') {
    const geom = computeEllipseGeometry(item.start, item.end, width, height);
    if (!geom.valid) return null;
    return (
      <Ellipse
        key={item.id}
        cx={geom.cx}
        cy={geom.cy}
        rx={geom.rx}
        ry={geom.ry}
        stroke={safeColor}
        strokeWidth={strokePx}
        fill="none"
      />
    );
  }

  // rect
  const nr = normalizeRect(item.start, item.end);
  const rw = nr.w * width;
  const rh = nr.h * height;
  if (rw < 0.5 && rh < 0.5) return null;
  return (
    <Rect
      key={item.id}
      x={nr.x * width}
      y={nr.y * height}
      width={rw}
      height={rh}
      stroke={safeColor}
      strokeWidth={strokePx}
      strokeLinejoin="round"
      fill="none"
    />
  );
}

const CROP_TOUCH_PAD_PX = 24;

function isPointInCropStage(point: { x: number; y: number }, rect: ViewportRect): boolean {
  if (rect.width <= 0 || rect.height <= 0) return false;
  return (
    point.x >= rect.x - CROP_TOUCH_PAD_PX
    && point.x <= rect.x + rect.width + CROP_TOUCH_PAD_PX
    && point.y >= rect.y - CROP_TOUCH_PAD_PX
    && point.y <= rect.y + rect.height + CROP_TOUCH_PAD_PX
  );
}

function computeCropHitRadius(rect: ViewportRect): { rx: number; ry: number } {
  return {
    rx: rect.width > 0 ? Math.max(0.05, Math.min(0.2, 26 / rect.width)) : 0.06,
    ry: rect.height > 0 ? Math.max(0.05, Math.min(0.2, 26 / rect.height)) : 0.06,
  };
}

/**
 * Lightweight header/stat probe on iOS / Android BEFORE decoding full image bitmaps,
 * closing the fail-open gap when picker metadata omits `fileSize` or `width`/`height`.
 */
async function probeNativeImageMeta(
  image: PickedImage,
): Promise<{ width?: number; height?: number; fileSize?: number }> {
  let fileSize = typeof image.fileSize === 'number' && image.fileSize > 0 ? image.fileSize : undefined;
  let width = typeof image.width === 'number' && image.width > 0 ? image.width : undefined;
  let height = typeof image.height === 'number' && image.height > 0 ? image.height : undefined;

  if (fileSize === undefined) {
    try {
      const info = await FileSystem.getInfoAsync(image.uri);
      if (info.exists && typeof (info as any).size === 'number' && (info as any).size > 0) {
        fileSize = (info as any).size as number;
      }
    } catch {}
  }

  if ((width === undefined || height === undefined) && typeof Image.getSize === 'function') {
    await new Promise<void>(resolve => {
      Image.getSize(
        image.uri,
        (w, h) => {
          if (w > 0 && h > 0) {
            width = w;
            height = h;
          }
          resolve();
        },
        () => resolve(),
      );
    });
  }

  return { width, height, fileSize };
}

/**
 * Downsample an oversized native image (`>= 10 MB` or `>= 8000 px`) into a bounded working copy
 * inside `anet-img-edit/` using strictly URI-only `ImageManipulator.manipulate(uri)`.
 */
async function downsampleNativeWorkingCopy(
  uri: string,
  targetWidth?: number,
  targetHeight?: number,
): Promise<{ uri: string; width: number; height: number }> {
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  const resizeAction = targetWidth && targetHeight
    ? { width: targetWidth, height: targetHeight }
    : { width: IMAGE_EDIT_WORKING_MAX_EDGE };
  const ctx = ImageManipulator.manipulate(uri).resize(resizeAction);
  try {
    const ref = await ctx.renderAsync();
    try {
      const saved = await ref.saveAsync({ compress: IMAGE_EDIT_JPEG_QUALITY, format: SaveFormat.JPEG });
      const managedUri = await adoptManagedImageTempFile(saved.uri, 'jpg');
      return { uri: managedUri, width: saved.width, height: saved.height };
    } finally {
      ref.release();
    }
  } finally {
    ctx.release();
  }
}

/**
 * Rotate and/or crop a local file URI on iOS / Android using `expo-image-manipulator`,
 * capping output long edge to `maxEdge` (2048px) and encoding crisp JPEG (`0.92`) to avoid
 * PNG bloat and prevent `prepareForUpload` from applying a second lossy re-compression.
 * Strictly URI-only (`ImageManipulator.manipulate(uri)`), releasing both `ImageRef` and context.
 */
async function transformNativeImageUri(
  uri: string,
  rotation: ImageRotationDeg,
  crop: NormalizedRect | null,
  knownSize?: Size2D | null,
  maxEdge: number = IMAGE_EDIT_EXPORT_MAX_EDGE,
): Promise<{ uri: string; width: number; height: number }> {
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  let natW = knownSize && knownSize.width > 0 ? knownSize.width : 0;
  let natH = knownSize && knownSize.height > 0 ? knownSize.height : 0;
  if (!(natW > 0 && natH > 0)) {
    const probeCtx = ImageManipulator.manipulate(uri);
    try {
      const probeRef = await probeCtx.renderAsync();
      try {
        natW = probeRef.width;
        natH = probeRef.height;
      } finally {
        probeRef.release();
      }
    } finally {
      probeCtx.release();
    }
  }

  const rotSize = rotatedDimensions({ width: natW, height: natH }, rotation);
  let ctx = ImageManipulator.manipulate(uri);
  if (rotation !== 0) {
    ctx = ctx.rotate(rotation);
  }
  let outW = rotSize.width;
  let outH = rotSize.height;
  if (crop) {
    const pxCrop = resolvePixelCropRect(crop, rotSize.width, rotSize.height);
    ctx = ctx.crop(pxCrop);
    outW = pxCrop.width;
    outH = pxCrop.height;
  }
  if (Math.max(outW, outH) > maxEdge) {
    const fitted = fitDimensionsWithinEdge({ width: outW, height: outH }, maxEdge);
    ctx = ctx.resize({ width: fitted.width, height: fitted.height });
  }
  try {
    const ref = await ctx.renderAsync();
    try {
      const saved = await ref.saveAsync({ compress: IMAGE_EDIT_JPEG_QUALITY, format: SaveFormat.JPEG });
      const managedUri = await adoptManagedImageTempFile(saved.uri, 'jpg');
      return { uri: managedUri, width: saved.width, height: saved.height };
    } finally {
      ref.release();
    }
  } finally {
    ctx.release();
  }
}

function renderCropOverlaySvg(
  crop: NormalizedRect,
  width: number,
  height: number,
  interactive: boolean,
) {
  if (width <= 0 || height <= 0) return null;
  const cx = crop.x * width;
  const cy = crop.y * height;
  const cw = crop.w * width;
  const ch = crop.h * height;
  const rx = cx + cw;
  const by = cy + ch;
  const maskOpacity = interactive ? 0.56 : 0.42;
  const arm = Math.max(10, Math.min(18, Math.min(cw, ch) * 0.24));
  const bar = Math.max(8, Math.min(18, Math.min(cw, ch) * 0.2));

  return (
    <Svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={StyleSheet.absoluteFill}
    >
      {/* Dimmed exterior mask (4 bands around crop window) */}
      {cy > 0.5 ? <Rect x={0} y={0} width={width} height={cy} fill="#000000" fillOpacity={maskOpacity} /> : null}
      {height - by > 0.5 ? <Rect x={0} y={by} width={width} height={height - by} fill="#000000" fillOpacity={maskOpacity} /> : null}
      {cx > 0.5 ? <Rect x={0} y={cy} width={cx} height={ch} fill="#000000" fillOpacity={maskOpacity} /> : null}
      {width - rx > 0.5 ? <Rect x={rx} y={cy} width={width - rx} height={ch} fill="#000000" fillOpacity={maskOpacity} /> : null}

      {/* Crop frame */}
      <Rect
        x={cx}
        y={cy}
        width={cw}
        height={ch}
        stroke="#FFFFFF"
        strokeWidth={interactive ? 2 : 1.25}
        strokeDasharray={interactive ? undefined : '5,4'}
        fill="none"
      />

      {interactive ? (
        <G>
          {/* 3x3 rule-of-thirds guides */}
          <Line x1={cx + cw / 3} y1={cy} x2={cx + cw / 3} y2={by} stroke="#FFFFFF" strokeOpacity={0.34} strokeWidth={1} />
          <Line x1={cx + (cw * 2) / 3} y1={cy} x2={cx + (cw * 2) / 3} y2={by} stroke="#FFFFFF" strokeOpacity={0.34} strokeWidth={1} />
          <Line x1={cx} y1={cy + ch / 3} x2={rx} y2={cy + ch / 3} stroke="#FFFFFF" strokeOpacity={0.34} strokeWidth={1} />
          <Line x1={cx} y1={cy + (ch * 2) / 3} x2={rx} y2={cy + (ch * 2) / 3} stroke="#FFFFFF" strokeOpacity={0.34} strokeWidth={1} />

          {/* 4 L-shaped corner handles */}
          <Path
            d={`M ${cx} ${cy + arm} L ${cx} ${cy} L ${cx + arm} ${cy} M ${rx - arm} ${cy} L ${rx} ${cy} L ${rx} ${cy + arm} M ${cx} ${by - arm} L ${cx} ${by} L ${cx + arm} ${by} M ${rx - arm} ${by} L ${rx} ${by} L ${rx} ${by - arm}`}
            stroke="#FFFFFF"
            strokeWidth={3.5}
            strokeLinecap="square"
            fill="none"
          />

          {/* 4 edge midpoint bars */}
          <Line x1={cx + cw / 2 - bar / 2} y1={cy} x2={cx + cw / 2 + bar / 2} y2={cy} stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" />
          <Line x1={cx + cw / 2 - bar / 2} y1={by} x2={cx + cw / 2 + bar / 2} y2={by} stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" />
          <Line x1={cx} y1={cy + ch / 2 - bar / 2} x2={cx} y2={cy + ch / 2 + bar / 2} stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" />
          <Line x1={rx} y1={cy + ch / 2 - bar / 2} x2={rx} y2={cy + ch / 2 + bar / 2} stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" />
        </G>
      ) : null}
    </Svg>
  );
}

export default function ImageAnnotatorModal({
  image,
  onClose,
  onSave,
  mode = 'draft',
  primaryActionLabel,
  selection, preview,
  onSend,
}: ImageAnnotatorModalProps) {
  const { t } = useTranslation();
  const s = useAnnotatorStyles();
  const safe = useModalSafePadding('fullScreen');
  const [state, setState] = useState<AnnotatorState>(() => createAnnotatorState());
  const [stageSize, setStageSize] = useState<Size2D>({ width: 0, height: 0 });
  const [imageSize, setImageSize] = useState<Size2D | null>(null);
  const [workingUri, setWorkingUri] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [blockedError, setBlockedError] = useState<string | null>(null);
  const [limitNotice, setLimitNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [capturingNative, setCapturingNative] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const captureViewRef = useRef<View | null>(null);
  const gestureLayerRef = useRef<View | null>(null);
  const drawingPointerIdRef = useRef<number | null>(null);
  const drawingActiveRef = useRef(false);
  const tempSessionRef = useRef(createEditorTempSession());

  // Reset editor state, probe metadata BEFORE full decode, enforce OOM guard, and clean up session temp files on close.
  const previewing = !!preview;
  useLayoutEffect(() => {
    const previousSession = tempSessionRef.current;
    void previousSession.discardAll();
    const session = createEditorTempSession();
    tempSessionRef.current = session;

    if (!image) {
      setWorkingUri(null);
      setImageSize(null);
      setPreparing(false);
      setBlockedError(null);
      setLimitNotice(null);
      return;
    }

    setState(createAnnotatorState());
    setExporting(false);
    setCapturingNative(false);
    setExportError(null);
    setBlockedError(null);
    setLimitNotice(null);
    setWorkingUri(null);
    setPreparing(true);
    drawingPointerIdRef.current = null;
    drawingActiveRef.current = false;

    let cancelled = false;

    const prepareImage = async () => {
      try {
        if (Platform.OS === 'web') {
          let w = image.width && image.width > 0 ? image.width : undefined;
          let h = image.height && image.height > 0 ? image.height : undefined;
          const fileSize = image.fileSize ?? image.webFile?.size;

          if ((w === undefined || h === undefined) && typeof (globalThis as any).Image === 'function') {
            await new Promise<void>(resolve => {
              const probe = new (globalThis as any).Image();
              probe.onload = () => {
                const nw = Number(probe.naturalWidth || probe.width || 0);
                const nh = Number(probe.naturalHeight || probe.height || 0);
                if (nw > 0 && nh > 0) {
                  w = nw;
                  h = nh;
                }
                resolve();
              };
              probe.onerror = () => resolve();
              probe.src = image.uri;
            });
          }
          if (cancelled) return;

          const guard = evaluateImageEditGuard({ width: w, height: h, fileSize });
          if (guard.kind === 'reject') {
            setBlockedError(t(guard.errorKey));
            setPreparing(false);
            return;
          }
          if (guard.kind === 'downsample') {
            setLimitNotice(t(guard.noticeKey));
          }
          if (w && h) setImageSize({ width: w, height: h });
          setWorkingUri(image.uri);
          setPreparing(false);
          return;
        }

        // Native iOS / Android: probe lightweight file stat + image header BEFORE decoding full bitmap.
        const meta = await probeNativeImageMeta(image);
        if (cancelled) return;

        // Close fail-open gap: if neither dimensions nor file size could be read, refuse blind full decode.
        if (meta.fileSize === undefined && (meta.width === undefined || meta.height === undefined)) {
          setBlockedError(t('annotator.loadFailed'));
          setPreparing(false);
          return;
        }

        const guard = evaluateImageEditGuard(meta);
        if (guard.kind === 'reject') {
          setBlockedError(t(guard.errorKey));
          setPreparing(false);
          return;
        }

        if (guard.kind === 'downsample') {
          const working = await downsampleNativeWorkingCopy(
            image.uri,
            guard.targetWidth,
            guard.targetHeight,
          );
          if (cancelled) {
            void cleanupManagedImageTempUri(working.uri);
            return;
          }
          session.track(working.uri);
          setWorkingUri(working.uri);
          setImageSize({ width: working.width, height: working.height });
          setLimitNotice(t(guard.noticeKey));
          setPreparing(false);
          return;
        }

        if (meta.width && meta.height) {
          setImageSize({ width: meta.width, height: meta.height });
        }
        setWorkingUri(image.uri);
        setPreparing(false);
      } catch {
        if (!cancelled) {
          setBlockedError(t('annotator.loadFailed'));
          setPreparing(false);
        }
      }
    };

    void prepareImage();

    return () => {
      cancelled = true;
      void session.discardAll();
    };
  }, [image, t, previewing]);

  const effectiveImageSize = useMemo<Size2D | null>(
    () => (imageSize ? rotatedDimensions(imageSize, state.rotation) : null),
    [imageSize, state.rotation],
  );

  const containRect = useMemo(
    () => computeAnnotatorStageBox(stageSize, effectiveImageSize),
    [stageSize, effectiveImageSize],
  );

  const handleCancel = useCallback(() => {
    if (exporting) return;
    drawingActiveRef.current = false;
    drawingPointerIdRef.current = null;
    void tempSessionRef.current.discardAll();
    onClose();
  }, [exporting, onClose]);

  useEdgeSwipeBackBlock(!!image || !!selection);
  useEffect(() => {
    if (!image || Platform.OS !== 'web' || !isHarmonyShell()) return;
    return registerHarmonyBackHandler(() => {
      handleCancel();
      return true;
    });
  }, [image, handleCancel]);

  // Background / inactive lifecycle guard: safely terminate in-progress strokes so returning never locks gestures.
  useEffect(() => {
    if (!image || Platform.OS === 'web') return;
    const sub = AppState.addEventListener?.('change', nextState => {
      if (nextState === 'background' || nextState === 'inactive') {
        drawingActiveRef.current = false;
        drawingPointerIdRef.current = null;
        setState(cur => cancelStroke(cur));
      }
    });
    return () => {
      sub?.remove?.();
    };
  }, [image]);

  // Desktop keyboard shortcuts: Escape to cancel, Ctrl/Cmd+Z to undo, Ctrl/Cmd+Shift+Z / Ctrl+Y to redo.
  useEffect(() => {
    if (!image || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      const action = resolveAnnotatorKeyAction(event);
      if (!action) return;
      event.preventDefault();
      if (action === 'cancel') {
        handleCancel();
      } else if (action === 'undo') {
        setState(cur => undo(cur));
      } else if (action === 'redo') {
        setState(cur => redo(cur));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [image, handleCancel]);

  // Keep latest containRect, effectiveImageSize, exporting/guard flags, and active tool accessible to gesture handlers.
  const liveRef = useRef({
    containRect,
    effectiveImageSize,
    exporting,
    blocked: !!blockedError || preparing,
    tool: state.tool,
  });
  liveRef.current = {
    containRect,
    effectiveImageSize,
    exporting,
    blocked: !!blockedError || preparing,
    tool: state.tool,
  };

  // Web / Desktop pointer events (supports mouse drag, touch, and stylus; blocks drag-select & scroll).
  useEffect(() => {
    if (!image || Platform.OS !== 'web') return;
    const el = gestureLayerRef.current as unknown as HTMLElement | null;
    if (!el || typeof el.addEventListener !== 'function') return;

    const toStagePoint = (e: PointerEvent) => {
      const box = el.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (liveRef.current.exporting || liveRef.current.blocked) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (drawingPointerIdRef.current !== null) return;
      const pt = toStagePoint(e);
      const rect = liveRef.current.containRect;
      const cropMode = liveRef.current.tool === 'crop';
      if (cropMode ? !isPointInCropStage(pt, rect) : !isPointInContainRect(pt, rect)) return;
      const norm = viewportToNormalized(pt, rect, { clamp: cropMode });
      if (!norm) return;
      e.preventDefault();
      drawingPointerIdRef.current = e.pointerId;
      try {
        el.setPointerCapture?.(e.pointerId);
      } catch {}
      const cropHitRadius = computeCropHitRadius(rect);
      const imgSize = liveRef.current.effectiveImageSize;
      setState(cur => beginStroke(cur, norm, { cropHitRadius, imageSize: imgSize }));
    };

    const onPointerMove = (e: PointerEvent) => {
      if (drawingPointerIdRef.current !== e.pointerId) return;
      e.preventDefault();
      const pt = toStagePoint(e);
      const norm = viewportToNormalized(pt, liveRef.current.containRect, { clamp: true });
      if (!norm) return;
      setState(cur => moveStroke(cur, norm));
    };

    const onPointerUp = (e: PointerEvent) => {
      if (drawingPointerIdRef.current !== e.pointerId) return;
      e.preventDefault();
      drawingPointerIdRef.current = null;
      try {
        el.releasePointerCapture?.(e.pointerId);
      } catch {}
      setState(cur => commitStroke(cur));
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (drawingPointerIdRef.current !== e.pointerId) return;
      drawingPointerIdRef.current = null;
      setState(cur => cancelStroke(cur));
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerCancel);
    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerCancel);
    };
  }, [image]);

  // iOS / Android single-finger PanResponder on the full-stage empty overlay (locationX/Y relative to stage).
  const nativePanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: (evt: GestureResponderEvent) => {
          if (Platform.OS === 'web' || liveRef.current.exporting || liveRef.current.blocked) return false;
          const touches = (evt.nativeEvent as any).touches;
          if (Array.isArray(touches) && touches.length > 1) return false;
          const pt = { x: evt.nativeEvent.locationX, y: evt.nativeEvent.locationY };
          const rect = liveRef.current.containRect;
          return liveRef.current.tool === 'crop'
            ? isPointInCropStage(pt, rect)
            : isPointInContainRect(pt, rect);
        },
        onMoveShouldSetPanResponder: (evt: GestureResponderEvent) => {
          if (Platform.OS === 'web' || liveRef.current.exporting || liveRef.current.blocked) return false;
          return drawingActiveRef.current && evt.nativeEvent.touches.length <= 1;
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt: GestureResponderEvent) => {
          const pt = { x: evt.nativeEvent.locationX, y: evt.nativeEvent.locationY };
          const rect = liveRef.current.containRect;
          const cropMode = liveRef.current.tool === 'crop';
          const norm = viewportToNormalized(pt, rect, { clamp: cropMode });
          if (!norm) return;
          drawingActiveRef.current = true;
          const cropHitRadius = computeCropHitRadius(rect);
          const imgSize = liveRef.current.effectiveImageSize;
          setState(cur => beginStroke(cur, norm, { cropHitRadius, imageSize: imgSize }));
        },
        onPanResponderMove: (evt: GestureResponderEvent) => {
          if (!drawingActiveRef.current) return;
          if (evt.nativeEvent.touches.length > 1) {
            drawingActiveRef.current = false;
            setState(cur => cancelStroke(cur));
            return;
          }
          const pt = { x: evt.nativeEvent.locationX, y: evt.nativeEvent.locationY };
          const norm = viewportToNormalized(pt, liveRef.current.containRect, { clamp: true });
          if (!norm) return;
          setState(cur => moveStroke(cur, norm));
        },
        onPanResponderRelease: () => {
          if (!drawingActiveRef.current) return;
          drawingActiveRef.current = false;
          setState(cur => commitStroke(cur));
        },
        onPanResponderTerminate: () => {
          if (!drawingActiveRef.current) return;
          drawingActiveRef.current = false;
          setState(cur => cancelStroke(cur));
        },
      }),
    [],
  );

  const handleStageLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setStageSize(prev => (prev.width === width && prev.height === height ? prev : { width, height }));
    }
  }, []);

  const handleImageLoad = useCallback((e: any) => {
    const src = e?.nativeEvent?.source;
    const w = Number(src?.width || 0);
    const h = Number(src?.height || 0);
    if (w > 0 && h > 0) {
      setImageSize(prev => (prev && prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    }
  }, []);

  const deliverEditedResult = useCallback(
    (originalUri: string, nextDraft: PickedImage, action: 'export_and_save' | 'export_and_send') => {
      if (action === 'export_and_send' && onSend) {
        onSend(originalUri, nextDraft, true);
      } else {
        onSave(originalUri, nextDraft);
      }
      onClose();
    },
    [onSend, onSave, onClose],
  );

  const handleDone = useCallback(async () => {
    if (!image || exporting || preparing) return;
    if (blockedError) {
      if (mode === 'presend') {
        void tempSessionRef.current.discardAll();
        if (onSend) onSend(image.uri, image, false);
        else onSave(image.uri, image);
        onClose();
      }
      return;
    }

    const committed = state.active || state.activeCrop ? commitStroke(state) : state;
    const primaryAction = resolveAnnotatorPrimaryAction(committed, mode);
    if (!shouldExportAnnotatedImage(committed)) {
      void tempSessionRef.current.discardAll();
      if (primaryAction === 'send_original') {
        if (onSend) onSend(image.uri, image, false);
        else onSave(image.uri, image);
      }
      onClose();
      return;
    }

    const activeSourceUri = workingUri ?? image.uri;
    const deliveryAction: 'export_and_save' | 'export_and_send' =
      primaryAction === 'export_and_send' ? 'export_and_send' : 'export_and_save';

    setExporting(true);
    setExportError(null);
    try {
      if (Platform.OS === 'web') {
        const result = await exportAnnotatedImageWeb(
          activeSourceUri,
          committed.items,
          image.fileName,
          undefined,
          committed.crop,
          { rotation: committed.rotation },
        );
        const nextDraft = buildWebAnnotatedDraft(image, result.blob, {
          width: result.width,
          height: result.height,
        });
        deliverEditedResult(image.uri, nextDraft, deliveryAction);
        return;
      }

      const annotated = hasAnnotations(committed);
      const cropped = hasCrop(committed);
      const rotated = hasRotation(committed);

      // Pure crop and/or 90° rotation on iOS / Android: transform directly at high resolution via expo-image-manipulator.
      if (!annotated && (cropped || rotated)) {
        const out = await transformNativeImageUri(
          activeSourceUri,
          committed.rotation,
          cropped ? committed.crop : null,
          imageSize,
          IMAGE_EDIT_EXPORT_MAX_EDGE,
        );
        tempSessionRef.current.track(out.uri);
        let fileSize: number | undefined;
        try {
          const info = await FileSystem.getInfoAsync(out.uri);
          if (info.exists && typeof (info as any).size === 'number') {
            fileSize = (info as any).size;
          }
        } catch {}
        await tempSessionRef.current.commitOutput(out.uri);
        const nextDraft = buildNativeAnnotatedDraft(image, out.uri, {
          width: out.width,
          height: out.height,
          fileSize,
          mimeType: 'image/jpeg',
        });
        deliverEditedResult(image.uri, nextDraft, deliveryAction);
        return;
      }

      // iOS / Android native export with strokes/annotations: capture at bounded HD resolution (up to 2048px)
      // instead of collapsing to the phone's 390pt logical width, then crop & adopt into anet-img-edit/.
      setCapturingNative(true);
      await waitAnimationFrames(2);
      const target = captureViewRef.current;
      if (!target) throw new Error('Capture target unavailable');
      const exportDims = computeNativeExportSize(effectiveImageSize, containRect, IMAGE_EDIT_EXPORT_MAX_EDGE);
      const { captureRef } = await import('react-native-view-shot');
      const rawCaptureUri = await captureRef(target, {
        format: cropped ? 'png' : 'jpg',
        quality: cropped ? 1 : IMAGE_EDIT_JPEG_QUALITY,
        width: exportDims.width,
        height: exportDims.height,
        result: 'tmpfile',
      });

      let finalUri: string;
      let outWidth = exportDims.width;
      let outHeight = exportDims.height;

      if (cropped) {
        try {
          const out = await transformNativeImageUri(
            rawCaptureUri,
            0,
            committed.crop,
            exportDims,
            IMAGE_EDIT_EXPORT_MAX_EDGE,
          );
          finalUri = out.uri;
          outWidth = out.width;
          outHeight = out.height;
        } finally {
          void FileSystem.deleteAsync(rawCaptureUri, { idempotent: true }).catch(() => {});
        }
      } else {
        finalUri = await adoptManagedImageTempFile(rawCaptureUri, 'jpg');
      }

      tempSessionRef.current.track(finalUri);
      let fileSize: number | undefined;
      try {
        const info = await FileSystem.getInfoAsync(finalUri);
        if (info.exists && typeof (info as any).size === 'number') {
          fileSize = (info as any).size;
        }
      } catch {}
      await tempSessionRef.current.commitOutput(finalUri);
      const nextDraft = buildNativeAnnotatedDraft(image, finalUri, {
        width: outWidth,
        height: outHeight,
        fileSize,
        mimeType: 'image/jpeg',
      });
      deliverEditedResult(image.uri, nextDraft, deliveryAction);
    } catch {
      setExportError(t('annotator.exportFailed'));
    } finally {
      setCapturingNative(false);
      setExporting(false);
    }
  }, [
    image,
    exporting,
    preparing,
    blockedError,
    mode,
    state,
    workingUri,
    imageSize,
    effectiveImageSize,
    containRect,
    onSend,
    onSave,
    onClose,
    deliverEditedResult,
    t,
  ]);

  if (!image && !selection) return null;

  const renderables = getRenderableAnnotations(state);
  const cropped = hasCrop(state);
  const cropToolActive = state.tool === 'crop';
  const showCropOverlay = cropToolActive || cropped;
  const controlsDisabled = exporting || preparing || !!blockedError;
  const undoEnabled = canUndo(state) && !controlsDisabled;
  const redoEnabled = canRedo(state) && !controlsDisabled;
  const clearEnabled = hasEdits(state) && !controlsDisabled;
  const primaryBtnDisabled = exporting || preparing || (!!blockedError && mode !== 'presend');
  const primaryLabel = primaryActionLabel ?? t(mode === 'presend' ? 'annotator.send' : 'annotator.done');
  const activeColor = sanitizeAnnotatorColor(state.color);
  const showColorRow = state.tool !== 'mosaic' && !cropToolActive;

  const topPad = {
    paddingTop: safe.paddingTop + spacing.xs,
    paddingBottom: spacing.xs,
    paddingLeft: safe.paddingLeft + spacing.md,
    paddingRight: safe.paddingRight + spacing.md,
  };
  const bottomPad = {
    paddingTop: spacing.xs,
    paddingBottom: safe.paddingBottom + spacing.sm,
    paddingLeft: safe.paddingLeft + spacing.md,
    paddingRight: safe.paddingRight + spacing.md,
  };
  const webOverlayStyle = Platform.OS === 'web'
    ? ({ touchAction: 'none', userSelect: 'none', cursor: 'crosshair' } as any)
    : null;

  const isQuarterTurn = state.rotation === 90 || state.rotation === 270;
  const rotatedImageStyle = isQuarterTurn
    ? {
        position: 'absolute' as const,
        width: containRect.height,
        height: containRect.width,
        left: (containRect.width - containRect.height) / 2,
        top: (containRect.height - containRect.width) / 2,
        transform: [{ rotate: `${state.rotation}deg` }],
      }
    : {
        width: containRect.width,
        height: containRect.height,
        transform: state.rotation ? [{ rotate: `${state.rotation}deg` }] : undefined,
      };

  const aspectLabel = (preset: CropAspectPreset) =>
    preset === 'free' ? t('annotator.aspect.free') : preset;

  return (
    <Modal
      visible
      transparent={false}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleCancel}
    >
      {selection ? <AlbumSelection selection={selection} back={handleCancel} /> :
        preview ? <AlbumPreview key={preview.index} controls={preview} back={handleCancel}
          uri={preparing ? null : workingUri} error={blockedError} notice={limitNotice} /> :
      <View style={s.root} testID="image-annotator-modal">
        {/* Top action bar */}
        <View style={[s.topBar, topPad]}>
          <View style={s.topSide}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('annotator.cancel')}
              testID="annotator-cancel"
              disabled={exporting}
              onPress={handleCancel}
              style={({ pressed }) => [s.textBtn, pressed && s.textBtnPressed]}
            >
              <Text style={s.cancelText}>{t('annotator.cancel')}</Text>
            </Pressable>
          </View>

          <View style={s.topCenter}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('annotator.undo')}
              testID="annotator-undo"
              disabled={!undoEnabled}
              onPress={() => setState(cur => undo(cur))}
              style={({ pressed }) => [
                s.iconBtn,
                pressed && undoEnabled && s.iconBtnPressed,
                !undoEnabled && s.iconBtnDisabled,
              ]}
            >
              <Ionicons name="arrow-undo-outline" size={20} color={colors.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('annotator.redo')}
              testID="annotator-redo"
              disabled={!redoEnabled}
              onPress={() => setState(cur => redo(cur))}
              style={({ pressed }) => [
                s.iconBtn,
                pressed && redoEnabled && s.iconBtnPressed,
                !redoEnabled && s.iconBtnDisabled,
              ]}
            >
              <Ionicons name="arrow-redo-outline" size={20} color={colors.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('annotator.clear')}
              testID="annotator-clear"
              disabled={!clearEnabled}
              onPress={() => setState(cur => clearAll(cur))}
              style={({ pressed }) => [
                s.iconBtn,
                pressed && clearEnabled && s.iconBtnPressed,
                !clearEnabled && s.iconBtnDisabled,
              ]}
            >
              <Ionicons name="trash-outline" size={19} color={colors.text} />
            </Pressable>
          </View>

          <View style={s.topSideRight}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={primaryLabel}
              testID="annotator-done"
              disabled={primaryBtnDisabled}
              onPress={handleDone}
              style={({ pressed }) => [
                s.doneBtn,
                (primaryBtnDisabled || pressed) && s.doneBtnDisabled,
              ]}
            >
              {exporting ? (
                <ActivityIndicator size="small" color={colors.onAccent} />
              ) : (
                <Text style={s.doneText}>{primaryLabel}</Text>
              )}
            </Pressable>
          </View>
        </View>

        {/* Center canvas stage */}
        <View style={s.stageWrap} onLayout={handleStageLayout} testID="annotator-stage">
          {blockedError ? (
            <View style={s.blockedWrap} testID="annotator-blocked">
              <Ionicons name="alert-circle-outline" size={40} color={colors.failed} />
              <Text style={s.blockedText}>{blockedError}</Text>
            </View>
          ) : !preparing && workingUri && containRect.width > 0 && containRect.height > 0 ? (
            <>
              <View
                ref={captureViewRef}
                collapsable={false}
                pointerEvents="none"
                testID="annotator-capture-frame"
                style={{
                  position: 'absolute',
                  left: containRect.x,
                  top: containRect.y,
                  width: containRect.width,
                  height: containRect.height,
                  overflow: 'hidden',
                }}
              >
                <Image
                  source={{ uri: workingUri }}
                  style={rotatedImageStyle}
                  resizeMode="stretch"
                  onLoad={handleImageLoad}
                />
                <Svg
                  width={containRect.width}
                  height={containRect.height}
                  viewBox={`0 0 ${containRect.width} ${containRect.height}`}
                  style={StyleSheet.absoluteFill}
                >
                  {renderables.map(item =>
                    renderAnnotationSvgItem(item, containRect.width, containRect.height, capturingNative),
                  )}
                </Svg>
              </View>
              {showCropOverlay ? (
                <View
                  pointerEvents="none"
                  testID="annotator-crop-overlay"
                  style={{
                    position: 'absolute',
                    left: containRect.x,
                    top: containRect.y,
                    width: containRect.width,
                    height: containRect.height,
                  }}
                >
                  {renderCropOverlaySvg(state.crop, containRect.width, containRect.height, cropToolActive)}
                </View>
              ) : null}
            </>
          ) : (
            <>
              {!preparing && workingUri ? (
                <Image
                  source={{ uri: workingUri }}
                  style={s.hiddenProbe}
                  onLoad={handleImageLoad}
                />
              ) : null}
              <View style={s.stageLoading} pointerEvents="none" testID="annotator-preparing">
                <ActivityIndicator size="small" color={colors.accent} />
                {preparing ? <Text style={s.preparingText}>{t('annotator.preparing')}</Text> : null}
              </View>
            </>
          )}

          {/* Full-stage gesture capture layer (blocks letterbox mis-taps via isPointInContainRect) */}
          <View
            ref={gestureLayerRef}
            testID="annotator-gesture-layer"
            style={[StyleSheet.absoluteFill, webOverlayStyle]}
            {...(Platform.OS === 'web' ? {} : nativePanResponder.panHandlers)}
          />
        </View>

        {/* Bottom tool dock */}
        <View style={[s.dock, bottomPad]}>
          <View style={s.dockInner}>
            {limitNotice && !exportError ? (
              <View style={s.noticeBanner} testID="annotator-notice">
                <Text style={s.noticeText}>{limitNotice}</Text>
              </View>
            ) : null}
            {exportError ? (
              <View style={s.errorBanner} testID="annotator-error">
                <Text style={s.errorText}>{exportError}</Text>
              </View>
            ) : null}

            {/* Color swatches + 3 stroke sizes, or crop aspect + 90° rotate controls when crop tool is active */}
            {cropToolActive ? (
              <View style={s.cropBar} testID="annotator-crop-bar">
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={s.aspectScroll}
                >
                  {CROP_ASPECT_PRESETS.map(preset => {
                    const selected = state.cropAspect === preset;
                    return (
                      <Pressable
                        key={preset}
                        accessibilityRole="button"
                        accessibilityLabel={aspectLabel(preset)}
                        accessibilityState={{ selected }}
                        testID={`annotator-aspect-${preset.replace(':', '-')}`}
                        disabled={controlsDisabled}
                        onPress={() => setState(cur => setCropAspect(cur, preset, effectiveImageSize))}
                        style={[s.aspectPill, selected && s.aspectPillOn]}
                      >
                        <Text style={[s.aspectPillText, selected && s.aspectPillTextOn]}>
                          {aspectLabel(preset)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                <View style={s.cropActionRow}>
                  <Text style={s.cropHintText} numberOfLines={1}>{t('annotator.cropHint')}</Text>
                  <View style={s.cropActionBtns}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('annotator.rotate90')}
                      testID="annotator-rotate-90"
                      disabled={controlsDisabled}
                      onPress={() => setState(cur => rotate90(cur, 'cw'))}
                      style={({ pressed }) => [
                        s.cropResetBtn,
                        (controlsDisabled || pressed) && s.cropResetBtnDisabled,
                      ]}
                    >
                      <Ionicons name="sync-outline" size={15} color={colors.accent} />
                      <Text style={s.cropResetText}>{t('annotator.rotate90')}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('annotator.cropReset')}
                      testID="annotator-crop-reset"
                      disabled={!cropped || controlsDisabled}
                      onPress={() => setState(cur => resetCrop(cur))}
                      style={({ pressed }) => [
                        s.cropResetBtn,
                        (!cropped || controlsDisabled || pressed) && s.cropResetBtnDisabled,
                      ]}
                    >
                      <Ionicons name="refresh-outline" size={15} color={colors.accent} />
                      <Text style={s.cropResetText}>{t('annotator.cropReset')}</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            ) : (
              <View style={s.subRow}>
                {showColorRow ? (
                  <>
                    <View style={s.swatchGroup} testID="annotator-colors">
                      {ANNOTATOR_COLORS.map(swatch => {
                        const selected = activeColor === swatch;
                        return (
                          <Pressable
                            key={swatch}
                            accessibilityRole="button"
                            accessibilityLabel={t(COLOR_LABEL_KEY[swatch])}
                            accessibilityState={{ selected }}
                            testID={`annotator-color-${swatch.slice(1).toLowerCase()}`}
                            disabled={controlsDisabled}
                            onPress={() => setState(cur => setColor(cur, sanitizeAnnotatorColor(swatch)))}
                            style={s.swatchHit}
                          >
                            <View style={[s.swatchRing, selected && s.swatchRingOn]}>
                              <View style={[s.swatchDot, { backgroundColor: swatch }]} />
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                    <View style={s.subDivider} />
                  </>
                ) : null}

                <View style={s.sizeGroup} testID="annotator-sizes">
                  {ANNOTATOR_STROKE_SIZES.map(sz => {
                    const selected = state.strokeSize === sz;
                    const dotPx = SIZE_DOT_PX[sz];
                    return (
                      <Pressable
                        key={sz}
                        accessibilityRole="button"
                        accessibilityLabel={t(SIZE_LABEL_KEY[sz])}
                        accessibilityState={{ selected }}
                        testID={`annotator-size-${sz}`}
                        disabled={controlsDisabled}
                        onPress={() => setState(cur => setStrokeSize(cur, sz))}
                        style={[s.sizeHit, selected && s.sizeHitOn]}
                      >
                        <View
                          style={[
                            s.sizeDot,
                            selected && s.sizeDotOn,
                            { width: dotPx, height: dotPx },
                          ]}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Primary tool bar */}
            <View style={s.toolRow} testID="annotator-tools">
              {ANNOTATOR_TOOLS.map(tool => {
                const selected = state.tool === tool;
                const meta = TOOL_META[tool];
                return (
                  <Pressable
                    key={tool}
                    accessibilityRole="tab"
                    accessibilityLabel={t(meta.labelKey)}
                    accessibilityState={{ selected }}
                    testID={`annotator-tool-${tool}`}
                    disabled={controlsDisabled}
                    onPress={() => setState(cur => setTool(cur, tool))}
                    style={({ pressed }) => [
                      s.toolBtn,
                      selected && s.toolBtnOn,
                      pressed && !selected && s.toolBtnPressed,
                    ]}
                  >
                    <Ionicons
                      name={meta.icon}
                      size={20}
                      color={selected ? colors.accent : colors.textSecondary}
                    />
                    <Text style={[s.toolLabel, selected && s.toolLabelOn]} numberOfLines={1}>
                      {t(meta.labelKey)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      </View>}
    </Modal>
  );
}
