import { useRef } from 'react';

// Phase 173 — finger signature (PNG data URL through onChange, '' when cleared). Same drawing as the
// customer contract page (pages/SignaturePage.jsx), as a component of its own so that page is untouched.
export default function SignaturePad({ onChange }) {
  const ref = useRef(null);
  const drawing = useRef(false);
  const last = useRef(null);
  const pos = e => {
    const c = ref.current, r = c.getBoundingClientRect(), s = e.touches ? e.touches[0] : e;
    return { x: (s.clientX - r.left) * (c.width / r.width), y: (s.clientY - r.top) * (c.height / r.height) };
  };
  const start = e => { e.preventDefault(); drawing.current = true; last.current = pos(e); };
  const stop = () => { drawing.current = false; };
  function draw(e) {
    e.preventDefault();
    if (!drawing.current) return;
    const c = ref.current, ctx = c.getContext('2d'), p = pos(e);
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
    last.current = p;
    onChange(c.toDataURL('image/png'));
  }
  function clear() { const c = ref.current; c.getContext('2d').clearRect(0, 0, c.width, c.height); onChange(''); }
  return (
    <div className="flex flex-col gap-1">
      <canvas ref={ref} width={600} height={200} aria-label="משטח חתימה"
        className="w-full rounded-xl border border-slate-400 bg-white touch-none"
        onMouseDown={start} onMouseMove={draw} onMouseUp={stop} onMouseLeave={stop}
        onTouchStart={start} onTouchMove={draw} onTouchEnd={stop} />
      <button type="button" onClick={clear} className="self-start min-h-11 px-1 text-sm font-bold text-violet-700 underline">ניקוי החתימה</button>
    </div>
  );
}
