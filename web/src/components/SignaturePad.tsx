import { useRef, type PointerEvent } from 'react';

/** Size of the picture. It is stretched to the box on screen, so turning the phone does not clear it. */
const WIDTH = 800;
const HEIGHT = 400;
/** A shorter line than this is a stray touch, not a signature. */
const MIN_INK = 40;

interface Props {
  disabled?: boolean;
  /** Called after each stroke with the drawing as a base64 PNG, or null when there is no real line yet. */
  onChange: (png: string | null) => void;
}

/** A box to draw in with a finger, pen or mouse. Give it a new `key` to clear it. */
export function SignaturePad({ disabled, onChange }: Props) {
  /** The finger that is drawing. Others are ignored, such as the palm of the hand. */
  const stroke = useRef<{ id: number; x: number; y: number } | null>(null);
  const ink = useRef(0);
  const started = useRef(false);

  function point(e: PointerEvent<HTMLCanvasElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - box.left) / box.width) * WIDTH,
      y: ((e.clientY - box.top) / box.height) * HEIGHT,
    };
  }

  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (disabled || stroke.current || e.button !== 0) return;
    const ctx = e.currentTarget.getContext('2d');
    if (!ctx) return;
    if (!started.current) {
      started.current = true;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }
    // Keeps the stroke going when the finger slides out of the box.
    e.currentTarget.setPointerCapture?.(e.pointerId);
    stroke.current = { id: e.pointerId, ...point(e) };
  }

  function move(e: PointerEvent<HTMLCanvasElement>) {
    const last = stroke.current;
    const ctx = last?.id === e.pointerId && e.currentTarget.getContext('2d');
    if (!last || !ctx) return;
    const next = point(e);
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(next.x, next.y);
    ctx.stroke();
    ink.current += Math.hypot(next.x - last.x, next.y - last.y);
    stroke.current = { id: last.id, ...next };
  }

  function end(e: PointerEvent<HTMLCanvasElement>) {
    if (stroke.current?.id !== e.pointerId) return;
    stroke.current = null;
    const [head, data] = e.currentTarget.toDataURL('image/png').split(',');
    onChange(ink.current >= MIN_INK && head === 'data:image/png;base64' ? data : null);
  }

  return (
    <canvas
      className="sign-pad"
      width={WIDTH}
      height={HEIGHT}
      role="img"
      aria-label="Box to draw your signature"
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    />
  );
}
