// Names a test run by the state of the linked core, with core.lock: "chain cac57fd", "chain up to 98325 a76bad0",
// "base 271138e" or "core <commit>", and the variant if it is not the default. RUN_LABEL sets another name. Run alone, it prints the label.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const kit = join(dirname(fileURLToPath(import.meta.url)), '../..');

export function runLabel() {
  if (process.env.RUN_LABEL) return process.env.RUN_LABEL;
  const variant = process.env.VARIANT || 'default';
  const browser = process.env.ENGINE || 'chromium';
  return coreLabel() + (variant === 'default' ? '' : ` ${variant}`) + (browser === 'chromium' ? '' : ` ${browser}`);
}

function coreLabel() {
  let head;
  try {
    head = execFileSync('git', ['-C', join(kit, 'core'), 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'no core';
  }
  const lock = readFileSync(join(kit, 'core.lock'), 'utf8');
  const value = (name) => lock.match(new RegExp(`^${name}=(\\S+)`, 'm'))?.[1];
  const short = head.slice(0, 7);
  if (head === value('TIP')) return `chain ${short}`;
  if (head === value('BASE')) return `base ${short}`;
  const change = lock.split('\n').find((line) => line.split(' ')[2] === head)?.split(' ')[0];
  return change ? `chain up to ${change} ${short}` : `core ${short}`;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(runLabel());
}
