import { memo, useEffect, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { lockDocumentSelection } from './composer-resize';
import { useTranslation } from './i18n-react';
import TaskFilterSidebar from './TaskFilterSidebar';
import { clampTaskSidebar, MIN_TASK_SIDEBAR, readTaskSidebarWidth, taskSidebarMax, writeTaskSidebarWidth } from './task-sidebar-prefs';
import { colors, radius } from './theme';
import { ds } from './ui-scale';

// Keep the expensive filter tree out of pointer moves unless its density changes.
const Filters = memo(TaskFilterSidebar);

export default function DesktopTaskSidebar({ railWidth, onNavigate }: { railWidth: number; onNavigate: () => void }) {
  const { t } = useTranslation();
  const max = taskSidebarMax(useWindowDimensions().width - railWidth);
  const [saved, setSaved] = useState(readTaskSidebarWidth);
  const [preview, setPreview] = useState<number | null>(null);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const drag = useRef<{ id: number; x: number; start: number; unlock: (() => void) | void } | null>(null);
  const clamp = (w: number) => clampTaskSidebar(w, max);
  const width = clamp(preview ?? saved ?? ds(220));
  const label = t('taskSidebar.resize');
  const active = hover || focus || preview !== null;
  const commit = (next: number | null) => {
    setSaved(next);
    writeTaskSidebarWidth(next);
  };
  const cancel = () => {
    drag.current?.unlock?.();
    drag.current = null;
    setPreview(null);
  };
  useEffect(() => {
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      drag.current?.unlock?.();
    };
  }, []);

  return (
    <View testID="desktop-workspace-sidebar" style={{ width, borderRightWidth: 1, borderRightColor: colors.border, zIndex: 1 }}>
      <Filters compact={width < 190} onNavigate={onNavigate} />
      <div
        data-testid="task-sidebar-resize" role="separator" aria-orientation="vertical" tabIndex={0}
        aria-label={label} title={label} aria-valuemin={MIN_TASK_SIDEBAR} aria-valuemax={max} aria-valuenow={width}
        style={{ position: 'absolute', top: 0, bottom: 0, right: -5, width: 9, cursor: 'col-resize',
          touchAction: 'none', userSelect: 'none', display: 'grid', placeItems: 'center' }}
        onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}
        onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
        onPointerDown={e => {
          if (e.button !== 0 || drag.current) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX, start: width, unlock: lockDocumentSelection() };
          setPreview(width);
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (d?.id === e.pointerId) setPreview(clamp(d.start + e.clientX - d.x));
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
          else if (e.key === 'Home') commit(MIN_TASK_SIDEBAR);
          else if (e.key === 'End') commit(max);
          else if (e.key === 'Enter') commit(null);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {active && <span style={{ position: 'absolute', width: 2, height: '100%', background: colors.accent }} />}
        <span style={{ width: 4, height: 32, borderRadius: radius.pill, background: active ? colors.accent : colors.textMuted, opacity: active ? 1 : 0.4 }} />
      </div>
    </View>
  );
}
