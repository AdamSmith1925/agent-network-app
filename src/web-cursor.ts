// React Native Web wiring and shared helpers for the desktop pointer cursor policy.
import { Platform } from 'react-native';
import { cursorPolicyCss } from './web-cursor-css';
import {
  CURSOR_STYLE_ELEMENT_ID,
  createCursorPolicyInstaller,
  type CursorStyleHostLike,
} from './web-cursor-dom';

export { CURSOR_STYLE_ELEMENT_ID };
export { CURSOR_ATTR, cursorPolicyCss, type CursorKind } from './web-cursor-css';

const IS_WEB = Platform.OS === 'web';

/** Override RN Web Pressable's blanket cursor:pointer on non-button backdrops & click-swallow sheets. */
export const WEB_DEFAULT_CURSOR_STYLE: object | null = IS_WEB ? { cursor: 'default' } : null;

/** Explicitly mark clickable file / link surfaces when nested inside a text container. */
export const WEB_POINTER_CURSOR_STYLE: object | null = IS_WEB ? { cursor: 'pointer' } : null;

/** Extra props for non-interactive Pressables (modal backdrops & click-swallow panels) on web. */
export const WEB_NON_INTERACTIVE_PRESSABLE_PROPS: object = IS_WEB ? { tabIndex: -1 } : {};

/** Merge `data-anet-cursor="text"` into a component's web `dataSet` without clobbering existing keys. */
export const withWebTextCursor = <T extends { dataSet?: Record<string, string> }>(
  props?: T,
): object => {
  if (!IS_WEB) return props ?? {};
  return {
    ...(props ?? {}),
    dataSet: {
      ...(props?.dataSet ?? {}),
      anetCursor: 'text',
    },
  };
};

const install = createCursorPolicyInstaller({
  getDocument: () => (globalThis as { document?: CursorStyleHostLike }).document ?? null,
  renderCss: () => cursorPolicyCss(!!(globalThis as any).__TAURI_INTERNALS__),
});

/** Install the desktop/web cursor policy stylesheet; no-op on native platforms. */
export const installWebCursorPolicy = (): (() => void) => {
  if (!IS_WEB) return () => {};
  return install();
};
