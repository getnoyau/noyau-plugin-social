// A modal window: Escape or a press outside closes it. A window opened from it, or the device's file picker, closes alone.
import { useEffect, useRef } from "react";

export function Dialog({ label, onClose, wide = false, onKeyDown, children }) {
  const box = useRef(null);
  useEffect(() => { const node = box.current; node.showModal(); return () => node.close(); }, []);
  return <dialog ref={box} className={wide ? "dialog dialog--wide" : "dialog"} aria-label={label} onKeyDown={onKeyDown} onCancel={(event) => { if (event.target !== box.current) return; event.preventDefault(); onClose(); }} onMouseDown={(event) => { if (event.target === box.current) onClose(); }}>{children}</dialog>;
}
