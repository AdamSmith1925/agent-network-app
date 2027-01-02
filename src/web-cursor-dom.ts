// DOM half of the desktop/web cursor policy, kept free of react-native so a
// unit test can drive it directly with a minimal fake document.

export const CURSOR_STYLE_ELEMENT_ID = 'anet-cursor-policy';

export interface CursorStyleElementLike {
  id: string;
  textContent: string | null;
  remove?: () => void;
}

export interface CursorStyleHostLike {
  head?: { appendChild(node: CursorStyleElementLike): void } | null;
  getElementById(id: string): CursorStyleElementLike | null;
  createElement(tagName: 'style'): CursorStyleElementLike;
}

/** Write `css` into the document's cursor policy <style> element, creating it once. */
export const applyCursorPolicyCss = (
  doc: CursorStyleHostLike | null | undefined,
  css: string,
): boolean => {
  if (!doc || !doc.head) return false;
  let style = doc.getElementById(CURSOR_STYLE_ELEMENT_ID);
  if (!style) {
    style = doc.createElement('style');
    style.id = CURSOR_STYLE_ELEMENT_ID;
    doc.head.appendChild(style);
  }
  style.textContent = css;
  return true;
};

export interface CursorInstallerDeps {
  getDocument: () => CursorStyleHostLike | null | undefined;
  renderCss: () => string;
}

/**
 * Install the cursor policy stylesheet once and return an idempotent teardown.
 * Teardown removes the element only when the last active mount unmounts (so
 * React StrictMode or multiple mounts never tear down an active sheet early).
 */
export const createCursorPolicyInstaller = (deps: CursorInstallerDeps) => {
  let activeCount = 0;
  return (): (() => void) => {
    activeCount += 1;
    let released = false;
    applyCursorPolicyCss(deps.getDocument(), deps.renderCss());
    return () => {
      if (released) return;
      released = true;
      activeCount = Math.max(0, activeCount - 1);
      if (activeCount === 0) {
        deps.getDocument()?.getElementById(CURSOR_STYLE_ELEMENT_ID)?.remove?.();
      }
    };
  };
};
