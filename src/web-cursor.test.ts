import fs from 'node:fs';
import { CURSOR_ATTR, cursorPolicyCss } from './web-cursor-css';
import {
  CURSOR_STYLE_ELEMENT_ID,
  applyCursorPolicyCss,
  createCursorPolicyInstaller,
  type CursorStyleElementLike,
  type CursorStyleHostLike,
} from './web-cursor-dom';

let passed = 0;
let total = 0;
const ck = (name: string, cond: boolean, detail?: string) => {
  total++;
  if (cond) {
    passed++;
    console.log(`PASS: ${name}`);
  } else {
    console.error(`FAIL: ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

const webCss = cursorPolicyCss(false);
const desktopCss = cursorPolicyCss(true);

// ---- 1. Pure CSS policy rules & cascade invariants --------------------------
ck('browser build guards cursor policy behind fine-pointer/hover media query',
  /@media\s*\(any-pointer:\s*fine\),\s*\(hover:\s*hover\)/.test(webCss));
ck('Tauri desktop shell emits rules unconditionally (bypasses WKWebView pointer:fine bug)',
  !/@media/.test(desktopCss) && desktopCss.includes(':where(html, body)'));
ck('zero !important declarations so explicit resize/grab/crosshair/row cursors always win',
  !/!important/i.test(webCss) && !/!important/i.test(desktopCss));
ck('every rule selector is wrapped in zero-specificity :where(...)',
  desktopCss.includes(':where(html, body)')
  && desktopCss.includes(`:where([${CURSOR_ATTR}="text"])`)
  && desktopCss.includes(`:where([disabled], [aria-disabled="true"], [${CURSOR_ATTR}="default"])`));
ck('baseline sets default arrow on html, body',
  /:where\(html,\s*body\)\s*\{\s*cursor:\s*default;\s*\}/.test(desktopCss));
ck('text inputs, textareas, contenteditable and textbox role get I-beam (text) cursor',
  desktopCss.includes('textarea,')
  && desktopCss.includes('[contenteditable="true"]')
  && desktopCss.includes('[role="textbox"]')
  && desktopCss.includes('input:not([type="checkbox"])'));
ck('marked readable/selectable text gets I-beam (text) cursor',
  desktopCss.includes(`:where([${CURSOR_ATTR}="text"]) {\n    cursor: text;\n  }`));
ck('links, files (treeitem), buttons and interactive controls get hand (pointer) cursor',
  desktopCss.includes('a[href]')
  && desktopCss.includes('button,')
  && desktopCss.includes('[role="link"]')
  && desktopCss.includes('[role="button"]')
  && desktopCss.includes('[role="tab"]')
  && desktopCss.includes('[role="menuitem"]')
  && desktopCss.includes('[role="treeitem"]')
  && desktopCss.includes(`[${CURSOR_ATTR}="pointer"]`));

const idxBase = desktopCss.indexOf(':where(html, body)');
const idxText = desktopCss.indexOf(`:where([${CURSOR_ATTR}="text"])`);
const idxPointer = desktopCss.indexOf('[role="link"]');
const idxDisabled = desktopCss.indexOf('[aria-disabled="true"]');
ck('cascade order: baseline < text < pointer (links/buttons win over text) < disabled/default',
  idxBase >= 0 && idxBase < idxText && idxText < idxPointer && idxPointer < idxDisabled,
  `indices=${JSON.stringify({ idxBase, idxText, idxPointer, idxDisabled })}`);

// ---- 2. DOM installer behaviour ---------------------------------------------
const fakeDoc = () => {
  const head: CursorStyleElementLike[] = [];
  const doc: CursorStyleHostLike & { children: CursorStyleElementLike[] } = {
    children: head,
    head: { appendChild: (node) => { head.push(node); } },
    getElementById: (id) => head.find(n => n.id === id) ?? null,
    createElement: () => {
      const el: CursorStyleElementLike = {
        id: '',
        textContent: null,
        remove: () => {
          const i = head.indexOf(el);
          if (i >= 0) head.splice(i, 1);
        },
      };
      return el;
    },
  };
  return doc;
};

const doc = fakeDoc();
ck('applyCursorPolicyCss writes once and reuses existing style element',
  applyCursorPolicyCss(doc, webCss) === true
  && doc.children.length === 1
  && applyCursorPolicyCss(doc, desktopCss) === true
  && doc.children.length === 1
  && doc.children[0].id === CURSOR_STYLE_ELEMENT_ID
  && doc.children[0].textContent === desktopCss);

const headless: CursorStyleHostLike = {
  head: null,
  getElementById: () => { throw new Error('must not query without head'); },
  createElement: () => { throw new Error('must not create without head'); },
};
ck('applyCursorPolicyCss tolerates null document and missing head',
  applyCursorPolicyCss(null, desktopCss) === false
  && applyCursorPolicyCss(undefined, desktopCss) === false
  && applyCursorPolicyCss(headless, desktopCss) === false);

const lifecycleDoc = fakeDoc();
const install = createCursorPolicyInstaller({
  getDocument: () => lifecycleDoc,
  renderCss: () => desktopCss,
});
const stop1 = install();
const stop2 = install();
ck('double install (StrictMode) keeps a single style element',
  lifecycleDoc.children.length === 1);
stop1();
stop1(); // idempotent double call
ck('tearing down one mount while another is active preserves the style element',
  lifecycleDoc.children.length === 1);
stop2();
ck('tearing down the last active mount removes the style element cleanly',
  lifecycleDoc.children.length === 0);

// ---- 3. Real codebase wiring ------------------------------------------------
const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n?/g, '\n');

const app = read('../App.tsx');
const uiText = read('./ui-text.tsx');
const md = read('./MarkdownMessage.tsx');
const chat = read('./ChatScreen.tsx');
const preview = read('./AttachmentTextPreview.tsx');
const sideThread = read('./SideThreadDrawer.tsx');
const removeSheet = read('./RemoveSheet.tsx');
const accountActions = read('./AccountRowActions.tsx');
const dialogFrame = read('./DialogFrame.tsx');

ck('App.tsx installs global web cursor policy alongside scrollbar theme',
  app.includes("import { installWebCursorPolicy } from './src/web-cursor';")
  && /useEffect\(\(\) => installWebCursorPolicy\(\), \[\]\)/.test(app));

ck('ui-text.tsx tags web selectable <Text> (without onPress) with anetCursor=text',
  uiText.includes("Platform.OS === 'web' && rest.selectable === true && !rest.onPress")
  && uiText.includes("anetCursor: 'text'"));

ck('MarkdownMessage tags text blocks with web text cursor and keeps LinkText cursor pointer',
  md.includes('withWebTextCursor')
  && md.includes("cursor: 'pointer'"));

ck('ChatScreen renders desktop message bubbles as View (no blanket Pressable pointer/tabindex) while keeping mobile Pressable',
  chat.includes('function MessageBubbleHost(')
  && chat.includes('if (pointer) {')
  && chat.includes('<MessageBubbleHost')
  && chat.includes('onLongPress={pointer ? undefined : () => openSelect('));

ck('modal backdrops and click-swallow panels opt out of Pressable pointer cursor on web',
  chat.includes('WEB_DEFAULT_CURSOR_STYLE')
  && preview.includes('WEB_DEFAULT_CURSOR_STYLE')
  && sideThread.includes('WEB_DEFAULT_CURSOR_STYLE')
  && removeSheet.includes('WEB_DEFAULT_CURSOR_STYLE')
  && accountActions.includes('WEB_DEFAULT_CURSOR_STYLE')
  && dialogFrame.includes('WEB_DEFAULT_CURSOR_STYLE'));

console.log(`\nweb-cursor: ${passed}/${total} passed`);
if (passed !== total) process.exit(1);
