import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && !path.endsWith('schema.d.ts') ? [path] : [];
  });
}

const rules: [string, RegExp][] = [
  ['currency style formatting', /style:\s*['"]currency['"]/],
  ['Intl.NumberFormat outside account-money.ts', /Intl\.NumberFormat/],
  ['toFixed', /\.toFixed\(/],
  // A `$1` right after a comma is a regex replacement string, not money.
  ['a dollar sign before an amount', /['"`]\$['"`]|(?<!,\s)['"`]\$\d|`\$\$\{/],
  ['the removed formatters', /formatAccountAmount|formatPreciseAmount/],
];

test('money is formatted only through account-money.ts', () => {
  const offences = sources(join(import.meta.dir, '..')).flatMap(path => {
    const text = readFileSync(path, 'utf8');
    return rules.filter(([name, pattern]) =>
      pattern.test(text) && !(path.endsWith('account-money.ts') && name.startsWith('Intl'))).map(([name]) => `${path}: ${name}`);
  });
  expect(offences).toEqual([]);
});
