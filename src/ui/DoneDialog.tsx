import { useEffect, useRef, type ReactNode } from 'react';

export type DoneMessage = { ok: boolean; title?: string; text: ReactNode };

/**
 * Pop-up shown after an action finishes: "ดำเนินการเสร็จแล้ว" on success, or what went wrong.
 * Closes with ตกลง, Enter, Escape or a click outside.
 */
export function DoneDialog({ msg, onClose }: { msg: DoneMessage | null; onClose: () => void }) {
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!msg) return;
    ok.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [msg, onClose]);
  if (!msg) return null;
  const title = msg.title ?? (msg.ok ? 'ดำเนินการเสร็จแล้ว' : 'ดำเนินการไม่สำเร็จ');
  return (
    <div className="done-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`done-dialog ${msg.ok ? 'is-ok' : 'is-bad'}`} role="dialog" aria-modal="true" aria-labelledby="done-title">
        <div className="done-icon" aria-hidden="true">{msg.ok ? '✓' : '!'}</div>
        <h3 id="done-title">{title}</h3>
        <div className="done-text">{msg.text}</div>
        <button ref={ok} type="button" onClick={onClose}>ตกลง</button>
      </div>
    </div>
  );
}
