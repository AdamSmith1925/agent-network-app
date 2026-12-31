// #44 — Guard test ensuring the redundant megaphone CommandBar entry is no longer
// mounted in AgentsScreen, ChatScreen, or StudioScreen, while keeping CommandBar.tsx
// and its standalone spec intact.
import { existsSync, readFileSync } from 'node:fs';

let pass = 0;
let total = 0;
const ck = (name: string, ok: boolean) => {
  total++;
  if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}`);
};

const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n?/g, '\n');

for (const file of ['src/AgentsScreen.tsx', 'src/ChatScreen.tsx', 'src/StudioScreen.tsx']) {
  const src = read(file);
  ck(`${file} does not import CommandBar`, !/from\s+['"]\.\/CommandBar['"]/.test(src));
  ck(`${file} does not render <CommandBar`, !/<CommandBar\b/.test(src));
}

ck('src/CommandBar.tsx remains intact for standalone spec and easy restore', existsSync('src/CommandBar.tsx'));
ck('tests/command/entry.spec.ts remains intact', existsSync('tests/command/entry.spec.ts'));

console.log(`\n${pass}/${total} passed`);
if (pass !== total) process.exit(1);
