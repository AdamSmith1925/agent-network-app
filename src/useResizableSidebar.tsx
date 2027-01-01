import { type ReactElement, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { lockDocumentSelection } from './composer-resize';
import {
  clampSidebarWidth,
  readSidebarWidth,
  SIDEBAR_RESIZE_SPECS,
  sidebarMaxWidth,
  writeSidebarWidth,
  type ResizableSidebarId,
} from './desktop-sidebar-resize';
import { useTranslation } from './i18n-react';
import { colors, radius } from './theme';

export interface ResizableSidebarBinding {
  readonly width: number;
  readonly style: { readonly width: number; readonly zIndex: number } | undefined;
  readonly handle: ReactElement | null;
}

/**
 * 桌面端第二栏可拖动调整宽度 Hook（交互与视觉对齐 DesktopTaskSidebar）：
 * - 仅在 Web/桌面端且 enabled=true 时渲染手柄与覆写宽度，原生手机/平板零影响；
 * - 窗口变窄时临时夹紧展示宽度，绝不覆盖用户保存的大屏偏好；
 * - 支持鼠标拖动、键盘左右微调（8px）、Home/End 极限、Escape 取消拖动、双击或 Enter 恢复默认宽度；
 * - 切换 id（如 Agent ↔ 协作动态 ↔ 服务器）时同步读取目标栏位宽度，首帧零闪烁且不卸载子列表。
 */
export function useResizableSidebar(opts: {
  id: ResizableSidebarId;
  enabled: boolean;
  availableWidth: number;
  defaultWidth: number;
}): ResizableSidebarBinding {
  const { id, enabled, availableWidth, defaultWidth } = opts;
  const { t } = useTranslation();
  const activeWeb = enabled && Platform.OS === 'web';
  const spec = SIDEBAR_RESIZE_SPECS[id];
  const max = sidebarMaxWidth(id, availableWidth);
  const [stored, setStored] = useState<{ id: ResizableSidebarId; width: number | null }>(() => ({
    id,
    width: activeWeb ? readSidebarWidth(id) : null,
  }));
  const [preview, setPreview] = useState<{ id: ResizableSidebarId; width: number } | null>(null);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const drag = useRef<{ id: number; x: number; start: number; unlock: (() => void) | void } | null>(null);

  const cancel = () => {
    drag.current?.unlock?.();
    drag.current = null;
    setPreview(null);
  };

  useEffect(() => {
    cancel();
    setHover(false);
    setFocus(false);
    setStored({ id, width: activeWeb ? readSidebarWidth(id) : null });
  }, [id, activeWeb]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      drag.current?.unlock?.();
    };
  }, []);

  if (!activeWeb) {
    return { width: defaultWidth, style: undefined, handle: null };
  }

  const saved = stored.id === id ? stored.width : readSidebarWidth(id);
  const activePreview = preview?.id === id ? preview.width : null;
  const clamp = (w: number) => clampSidebarWidth(id, w, max);
  const width = clamp(activePreview ?? saved ?? defaultWidth);
  const label = t('sidebar.resizeNamed', { name: t(spec.navLabelKey) });
  const active = hover || focus || activePreview !== null;

  const commit = (next: number | null) => {
    setStored({ id, width: next });
    writeSidebarWidth(id, next);
  };

  const handle = (
    <div
      data-testid={spec.testID}
      role="separator"
      aria-orientation="vertical"
      tabIndex={0}
      aria-label={label}
      title={label}
      aria-valuemin={spec.min}
      aria-valuemax={max}
      aria-valuenow={width}
      style={{
        position: 'absolute',
        top: 0,
        bottom: 0,
        right: -5,
        width: 9,
        cursor: 'col-resize',
        touchAction: 'none',
        userSelect: 'none',
        display: 'grid',
        placeItems: 'center',
        zIndex: 5,
      }}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      onPointerDown={e => {
        if (e.button !== 0 || drag.current) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { id: e.pointerId, x: e.clientX, start: width, unlock: lockDocumentSelection() };
        setPreview({ id, width });
      }}
      onPointerMove={e => {
        const d = drag.current;
        if (d?.id === e.pointerId) setPreview({ id, width: clamp(d.start + e.clientX - d.x) });
      }}
      onPointerUp={e => {
        const d = drag.current;
        if (d?.id !== e.pointerId) return;
        const next = clamp(d.start + e.clientX - d.x);
        if (next !== d.start) commit(next);
        cancel();
      }}
      onLostPointerCapture={e => { if (drag.current?.id === e.pointerId) cancel(); }}
      onPointerCancel={e => { if (drag.current?.id === e.pointerId) cancel(); }}
      onDoubleClick={() => commit(null)}
      onKeyDown={e => {
        if (e.key === 'Escape' && drag.current) cancel();
        else if (drag.current) return;
        else if (e.key === 'ArrowLeft') commit(clamp(width - 8));
        else if (e.key === 'ArrowRight') commit(clamp(width + 8));
        else if (e.key === 'Home') commit(spec.min);
        else if (e.key === 'End') commit(max);
        else if (e.key === 'Enter') commit(null);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {active && <span style={{ position: 'absolute', width: 2, height: '100%', background: colors.accent }} />}
      <span
        style={{
          width: 4,
          height: 32,
          borderRadius: radius.pill,
          background: active ? colors.accent : colors.textMuted,
          opacity: active ? 1 : 0.4,
        }}
      />
    </div>
  );

  return {
    width,
    style: { width, zIndex: 1 },
    handle,
  };
}
