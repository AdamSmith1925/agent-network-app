// Pure stylesheet generator for the desktop/web pointer cursor policy.
// Kept free of react-native so unit tests can exercise it directly.
//
// Policy (all rules wrapped in zero-specificity :where(...) so explicit inline
// or React Native Web cursor styles — col-resize, ns-resize, ew-resize, grab,
// grabbing, crosshair, zoom-in, not-allowed, or intentional row overrides —
// always win cleanly):
//   1. Non-interactive baseline (html, body): default arrow.
//   2. Text inputs, rich editors & marked readable/selectable text: I-beam (text).
//   3. Hyperlinks, clickable files, buttons & interactive controls: hand (pointer).
//   4. Disabled controls & explicitly non-interactive surfaces: default arrow.

export { CURSOR_STYLE_ELEMENT_ID } from './web-cursor-dom';

export const CURSOR_ATTR = 'data-anet-cursor';
export type CursorKind = 'text' | 'pointer' | 'default';

export const cursorPolicyCss = (desktopShell = false): string => {
  const rules = `
  :where(html, body) {
    cursor: default;
  }
  :where(
    input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"]):not([type="file"]):not([type="color"]):not([type="image"]),
    textarea,
    [contenteditable="true"],
    [contenteditable=""],
    [role="textbox"]
  ) {
    cursor: text;
  }
  :where([${CURSOR_ATTR}="text"]) {
    cursor: text;
  }
  :where(
    a[href],
    button,
    summary,
    select,
    label[for],
    input[type="checkbox"],
    input[type="radio"],
    input[type="button"],
    input[type="submit"],
    input[type="reset"],
    input[type="file"],
    input[type="range"],
    input[type="color"],
    [role="link"],
    [role="button"],
    [role="tab"],
    [role="menuitem"],
    [role="checkbox"],
    [role="radio"],
    [role="switch"],
    [role="option"],
    [role="treeitem"],
    [${CURSOR_ATTR}="pointer"]
  ) {
    cursor: pointer;
  }
  :where([disabled], [aria-disabled="true"], [${CURSOR_ATTR}="default"]) {
    cursor: default;
  }
`;
  if (desktopShell) return rules;
  return `
/* Touch-only browsers do not need desktop pointer overrides; pointer:fine is
   unreliable in macOS WKWebView, so the Tauri shell bypasses this guard. */
@media (any-pointer: fine), (hover: hover) {${rules}}
`;
};
