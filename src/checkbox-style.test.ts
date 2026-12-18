import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const styles = readFileSync(join(import.meta.dir, 'styles.css'), 'utf8');

test('every checkbox is one small standard size, not the size of a text input', () => {
  // The rule for text inputs (full width, 37 px tall) must not size a checkbox: one rule gives every checkbox its size.
  const rule = /(?:^|\n)input\[type="checkbox"\], input\[type="radio"\] \{([^}]*)\}/.exec(styles)?.[1] ?? '';
  expect(rule).toContain('width: 16px');
  expect(rule).toContain('height: 16px');
  expect(rule).toContain('min-height: 0');
  expect(rule).toContain('flex: none');
  // No rule scoped to a screen sizes a checkbox again: the Studio's table rules leave checkboxes out.
  const studio = readFileSync(join(import.meta.dir, 'components/studio/studio.css'), 'utf8');
  for (const line of studio.split('\n').filter(line => /(^|[\s,>])input\b[^{]*\{[^}]*\b(width|min-height|height)\s*:/.test(line))) {
    const selectors = line.slice(0, line.indexOf('{')).split(',').filter(selector => /\binput\b/.test(selector));
    for (const selector of selectors) expect(selector.includes(':not([type="checkbox"])') || />\s*input/.test(selector)).toBe(true);
  }
  // It comes after the text-input rule, which has the same specificity for width and min-height.
  expect(styles.indexOf('input[type="checkbox"], input[type="radio"] {')).toBeGreaterThan(styles.indexOf('input, select, textarea { width: 100%'));
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

test('every checkbox sits in a label, so its text or its table cell can be tapped, not only the box', () => {
  const bare = sources(import.meta.dir).flatMap(path => {
    const text = readFileSync(path, 'utf8');
    return [...text.matchAll(/<input type="checkbox"/g)].filter(match => {
      // The nearest label tag before the box must be one that is still open.
      const before = text.slice(0, match.index);
      return before.lastIndexOf('<label') <= before.lastIndexOf('</label>');
    }).map(match => `${path}:${text.slice(0, match.index).split('\n').length}`);
  });
  expect(bare).toEqual([]);
});
