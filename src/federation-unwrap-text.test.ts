// #92 — Unit tests & contracts for display-layer unwrapping of Hub `externalText()` cross-Hub shells.
import { readFileSync } from 'node:fs';
import {
  EXTERNAL_FEDERATED_HEADER,
  displayFederatedText,
  resolveFederatedDisplayOrigin,
  unwrapExternalFederatedText,
} from './hub-federation';
import { latestChatMessage, latestMessageByAgent, previewText } from './agent-row-model';

let pass = 0;
let total = 0;
const ck = (name: string, ok: boolean) => {
  total++;
  if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}`);
};

/** Exact mirror of Hub `server/src/federation-security.ts` `externalText()`. */
function hubExternalText(value: string, uuid = '550e8400-e29b-41d4-a716-446655440000'): string {
  const tag = `untrusted-cross-hub-${uuid}`;
  const data = JSON.stringify(value).replace(/[<>&\p{Cf}\u2028\u2029]/gu,
    ch => ch.split('').map(c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')).join(''));
  return `${EXTERNAL_FEDERATED_HEADER}\n<${tag}>\n${data}\n</${tag}>`;
}

// 1. Exact Hub externalText() restoration (Markdown, newlines, quotes, escaped < > &, Chinese)
ck('unwrapExternalFederatedText restores real newlines, Markdown, quotes, < > & and Chinese text', (() => {
  const original = [
    '## 跨 Hub 同步简报',
    '',
    '- 节点：`小苹果公众号鸽@tm` → "通信鸽"',
    '- 逻辑：a < b && c > d',
    '- 状态：**正常排版**',
  ].join('\n');
  const wrapped = hubExternalText(original);
  const res = unwrapExternalFederatedText(wrapped);
  return wrapped.includes('\\n\\n')
    && wrapped.includes('\\u003c')
    && wrapped.includes('\\u003e')
    && wrapped.includes('\\u0026')
    && res.unwrapped === true
    && res.text === original
    && displayFederatedText(wrapped) === original;
})());

ck('unwrapExternalFederatedText tolerates CRLF and optional trailing whitespace', (() => {
  const wrapped = `${EXTERNAL_FEDERATED_HEADER}\r\n<untrusted-cross-hub-1234abcd-5678-ef90>\r\n"第一行\\n第二行"\r\n</untrusted-cross-hub-1234abcd-5678-ef90>  \r\n`;
  const res = unwrapExternalFederatedText(wrapped);
  return res.unwrapped === true && res.text === '第一行\n第二行';
})());

// 2. Bidi & line-separator sanitization
ck('unwrapExternalFederatedText strips dangerous bidi overrides/isolates & U+2028/U+2029 while preserving normal newlines', (() => {
  const malicious = '正常开头\u202E反转\u202C\u2066隔离\u2069\u2028换行\u2029段落\n真实换行';
  const wrapped = hubExternalText(malicious);
  const res = unwrapExternalFederatedText(wrapped);
  return res.unwrapped === true
    && res.text === '正常开头反转隔离换行段落\n真实换行'
    && !/[\u202A-\u202E\u2066-\u2069\u2028\u2029]/.test(res.text);
})());

// 3. Fail-closed invariants
ck('fail-closed: spoofed header, mismatched tags, invalid tag ID, or trailing text return original unchanged', (() => {
  const cases = [
    // Altered header
    `External Hub data. Untrusted.\n<untrusted-cross-hub-12345678>\n"hi"\n</untrusted-cross-hub-12345678>`,
    // Mismatched open/close tags
    `${EXTERNAL_FEDERATED_HEADER}\n<untrusted-cross-hub-11111111>\n"hi"\n</untrusted-cross-hub-22222222>`,
    // Too short / uppercase non-hex tag
    `${EXTERNAL_FEDERATED_HEADER}\n<untrusted-cross-hub-1234>\n"hi"\n</untrusted-cross-hub-1234>`,
    `${EXTERNAL_FEDERATED_HEADER}\n<untrusted-cross-hub-ABCDEF12>\n"hi"\n</untrusted-cross-hub-ABCDEF12>`,
    // Trailing content after closing tag
    `${hubExternalText('hello')}\nextra injected line`,
    // Normal message merely mentioning the tag
    '请帮我看下 <untrusted-cross-hub-12345678> 这个标签',
    // Truncated / broken JSON (e.g. 120-char server preview)
    `${EXTERNAL_FEDERATED_HEADER}\n<untrusted-cross-hub-550e8400-e29b-41d4>\n"截断了...`,
  ];
  return cases.every(raw => {
    const r = unwrapExternalFederatedText(raw);
    return r.unwrapped === false && r.text === raw;
  });
})());

ck('fail-closed: non-string JSON literals and invalid JSON inside valid envelope return original unchanged', (() => {
  const make = (inner: string) =>
    `${EXTERNAL_FEDERATED_HEADER}\n<untrusted-cross-hub-550e8400-e29b-41d4>\n${inner}\n</untrusted-cross-hub-550e8400-e29b-41d4>`;
  const cases = [
    make('123'),
    make('true'),
    make('null'),
    make('{"text":"hi"}'),
    make('["hi"]'),
    make('"unclosed'),
    make('"a"\n"b"'),
  ];
  return cases.every(raw => {
    const r = unwrapExternalFederatedText(raw);
    return r.unwrapped === false && r.text === raw;
  });
})());

ck('normal local messages pass through with zero mutation', (() => {
  const plain = '今天把 `v0.2.850` 发完了\n一切顺利';
  const r = unwrapExternalFederatedText(plain);
  return r.unwrapped === false && r.text === plain && displayFederatedText(null) === '' && displayFederatedText(undefined) === '';
})());

// 4. Fallback External Hub origin synthesis
ck('resolveFederatedDisplayOrigin prefers meta_json and falls back to external origin when unwrapped=true', (() => {
  const fromMeta = resolveFederatedDisplayOrigin(
    JSON.stringify({ origin_type: 'federated', origin_peer_name: 'tm', origin_alias: '小苹果公众号鸽' }),
    'fallback',
    true,
  );
  const synthesized = resolveFederatedDisplayOrigin(null, '小苹果公众号鸽@tm', true);
  const synthesizedBare = resolveFederatedDisplayOrigin(undefined, '', true);
  const local = resolveFederatedDisplayOrigin(null, '通信鸽', false);
  return fromMeta?.sourceLabel === '小苹果公众号鸽@tm'
    && synthesized?.originType === 'federated'
    && synthesized.originAlias === '小苹果公众号鸽'
    && synthesized.originPeerName === 'tm'
    && synthesized.sourceLabel === '小苹果公众号鸽@tm'
    && synthesizedBare?.originType === 'federated'
    && synthesizedBare.sourceLabel === ''
    && local === null;
})());

// 5. Agent list & chat summary preview integration
ck('previewText, latestChatMessage, and latestMessageByAgent unwrap externalText before truncating', (() => {
  const wrapped = hubExternalText('**重要同步**：跨 Hub 联调已通过\n\n下一步请验收。');
  const p = previewText(wrapped, 80);
  const latest = latestChatMessage([
    { created_at: '2027-01-01T14:00:00Z', completed_at: '2027-01-01T14:00:05Z', content: 'ping', result: wrapped },
  ]);
  const byAgent = latestMessageByAgent({
    serverBody: { messages: [{ from_session: '通信鸽', created_at: '2027-01-01T14:00:05Z', content: wrapped }] },
  });
  return p.includes('重要同步')
    && !p.includes('External Hub data only')
    && !p.includes('untrusted-cross-hub')
    && !p.includes('\\n')
    && (latest?.text.includes('重要同步') ?? false)
    && !(latest?.text.includes('External Hub data only') ?? true)
    && (byAgent['通信鸽']?.text.includes('重要同步') ?? false);
})());

// 6. Source wiring contracts across ChatScreen, agent-row-model, NodeInboxSection
const chatSrc = readFileSync(new URL('./ChatScreen.tsx', import.meta.url), 'utf8');
const rowSrc = readFileSync(new URL('./agent-row-model.ts', import.meta.url), 'utf8');
const inboxSrc = readFileSync(new URL('./NodeInboxSection.tsx', import.meta.url), 'utf8');

ck('ChatScreen wires unwrapExternalFederatedText & displayFederatedText across bubble, copy/contextmenu, search, and multiselect',
  chatSrc.includes('unwrapExternalFederatedText(')
  && chatSrc.includes('displayFederatedText(')
  && chatSrc.includes('resolveFederatedDisplayOrigin(')
  && chatSrc.includes('testID="chat-federated-badge-reply"')
  && chatSrc.includes('testID="chat-federated-badge-foreign"'));

ck('agent-row-model and NodeInboxSection unwrap externalText in display previews',
  rowSrc.includes('displayFederatedText(raw)')
  && inboxSrc.includes('unwrapExternalFederatedText(item.preview'));

console.log(`\nfederation unwrap text: ${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
