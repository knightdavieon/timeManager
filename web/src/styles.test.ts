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

const LIGHT = ['surface', 'surface-low', 'surface-high'];
const TEXT: [string, string][] = [
  ...LIGHT.flatMap((b): [string, string][] => [
    ['on-surface', b],
    ['on-variant', b],
    ['primary', b],
    ['error', b],
  ]),
  ['on-primary', 'primary'],
  ['on-secondary-c', 'secondary-c'],
  ['on-tertiary-c', 'tertiary-c'],
  ['on-error-c', 'error-c'],
  ['on-warn-c', 'warn-c'],
  ['on-board', 'board'],
  ['on-board-2', 'board'],
];
const OUTLINES: [string, string][] = [
  ...LIGHT.flatMap((b): [string, string][] => [
    ['outline', b],
    ['primary', b],
  ]),
  ['board-line', 'board'],
  ['board-focus', 'board'],
];

describe('TimeManager look', () => {
  it.each(TEXT)('%s text on %s meets WCAG AA (4.5:1)', (fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(OUTLINES)('%s outline on %s meets WCAG AA (3:1)', (fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(3);
  });

  it('keeps every colour in the palette, so the checks above cover them', () => {
    // The black and clear in a mask only cut a shape.
    const rules = css.slice(css.indexOf('}')).replace(/(?:-webkit-)?mask:[^;]*;/g, '');
    expect(rules.match(/#[0-9a-f]{3,8}\b/gi)).toBeNull();
  });

  it('asks for nothing outside the app, so the kiosk looks the same offline', () => {
    expect(css).not.toMatch(/@import|url\(/);
  });

  it('hides the menu and controls on paper, and keeps the phone layout off it', () => {
    const print = css.slice(css.indexOf('@media print'));
    expect(print).toMatch(/\.side, \.skip, \.no-print \{ display: none !important; \}/);
    // A sheet of paper is as narrow as a phone rule, so those rules must be for screens only.
    expect(css.match(/@media \((?:min|max)-width/g)).toBeNull();
  });

  it('names the browser tab TimeManager', () => {
    expect(readFileSync('index.html', 'utf8')).toContain('<title>TimeManager</title>');
  });
});
