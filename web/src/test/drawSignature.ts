import { fireEvent, screen } from '@testing-library/react';
import { vi } from 'vitest';

/** What the fake canvas gives back, as base64. It starts like a real PNG. */
export const FAKE_PNG = 'iVBORw0KGgoAAAANSUhEUg==';

/** jsdom cannot draw, so this stands in for the canvas. Returns the drawing calls. */
export function fakeCanvas(png = FAKE_PNG) {
  const ctx = { fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn() };
  const proto = HTMLCanvasElement.prototype;
  vi.spyOn(proto, 'getContext').mockReturnValue(ctx as never);
  vi.spyOn(proto, 'toDataURL').mockReturnValue(`data:image/png;base64,${png}`);
  vi.spyOn(proto, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 200));
  return ctx;
}

export const signatureBox = () => screen.getByRole('img', { name: 'Box to draw your signature' });

export function drawSignature(to = { clientX: 200, clientY: 100 }) {
  const box = signatureBox();
  fireEvent.pointerDown(box, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(box, { pointerId: 1, ...to });
  fireEvent.pointerUp(box, { pointerId: 1, ...to });
}
