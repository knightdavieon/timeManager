import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/styles.css', 'utf8');

function luminance(name: string): number {
  const hex = new RegExp(`--${name}: #([0-9a-f]{6});`).exec(css)?.[1];
  if (!hex) throw new Error(`No colour --${name}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT: [string, string][] = [
  ...['bg', 'surface', 'soft', 'primary', 'primary-hover', 'warn-bg', 'info-bg'].map((b): [string, string] => ['text', b]),
  ...['bg', 'surface', 'soft'].flatMap((b): [string, string][] => [
    ['muted', b],
    ['danger', b],
    ['success', b],
  ]),
];
const OUTLINES: [string, string][] = ['bg', 'surface', 'soft'].flatMap((b): [string, string][] => [
  ['field-line', b],
  ['accent', b],
]);

describe('TimeManager look', () => {
  it.each(TEXT)('%s text on %s meets WCAG AA (4.5:1)', (fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(OUTLINES)('%s outline on %s meets WCAG AA (3:1)', (fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(3);
  });

  it('keeps every colour in the palette, so the checks above cover them', () => {
    expect(css.slice(css.indexOf('}')).match(/#[0-9a-f]{3,8}\b/gi)).toBeNull();
  });

  it('names the browser tab TimeManager', () => {
    expect(readFileSync('index.html', 'utf8')).toContain('<title>TimeManager</title>');
  });
});
