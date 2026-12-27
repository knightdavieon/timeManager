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

  it('shows the wood only as a 14px strip along the top', () => {
    const wood = /--wood: ([^;]*);/.exec(css)?.[1] ?? '';
    const layers = wood.split(/,\s*(?=repeating-linear-gradient)/);
    expect(layers).toHaveLength(2);
    // A size after var(--wood) would reach the last layer only, so every layer has its own.
    for (const layer of layers) expect(layer).toMatch(/\) top \/ 100% 14px no-repeat$/);
    const uses = css.match(/[\w-]+: [^;{}]*var\(--wood\)[^;]*;/g) ?? [];
    expect(uses).toHaveLength(3);
    for (const use of uses) expect(use).toMatch(/^background: var\(--wood\), var\(--[\w-]+\);$/);
  });

  it('packs the dashboard cards in columns, and in one column on phones', () => {
    expect(css).toMatch(/\n\.widgets \{ columns: 20rem;/);
    expect(css).toMatch(/\.widgets \.card \{[^}]*break-inside: avoid;/);
    const phone = css.slice(css.lastIndexOf('@media screen and (max-width: 800px)'), css.indexOf('Compact owner'));
    expect(phone).toContain('.widgets { columns: auto; }');
  });

  it('makes only mouse screens compact, and leaves the kiosk alone', () => {
    const start = css.indexOf('@media screen and (min-width: 1001px) and (hover: hover) and (pointer: fine)');
    expect(start).toBeGreaterThan(0);
    const compact = css.slice(start, css.indexOf('/* Printed timesheets'));
    expect(compact).toContain('.navlink { min-height: 30px;');
    expect(compact).not.toMatch(/kiosk|\.board|\.pin-|\.name-grid|\.punch/);
    // Rules for bare elements would reach the kiosk too, so each one is tied to .page.
    expect(compact).not.toMatch(/^ {2}(?:button|input|select|textarea|summary|h1|h2|p|th|td)\b/m);
    expect(css).toMatch(/\nbutton, \.btn \{[^}]*min-height: 48px;/);
    expect(css).toMatch(/\n\.navlink \{[^}]*min-height: 48px;/);
  });

  it('names the browser tab TimeManager', () => {
    expect(readFileSync('index.html', 'utf8')).toContain('<title>TimeManager</title>');
  });
});
