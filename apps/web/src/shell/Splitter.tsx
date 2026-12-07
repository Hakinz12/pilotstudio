import { useRef, type KeyboardEvent, type PointerEvent } from "react";

interface Props {
  label: string;
  /** Called with how far the pointer moved since the last call (positive = right). */
  onDrag(deltaPx: number): void;
  onReset(): void;
  /** Keyboard step in px. */
  step?: number;
}

/** A thin draggable divider. Works with mouse, touch and pen, and with the arrow keys; double-click resets. */
export function Splitter({ label, onDrag, onReset, step = 16 }: Props) {
  const last = useRef<number | undefined>(undefined);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    last.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (last.current === undefined) return;
    const dx = e.clientX - last.current;
    last.current = e.clientX;
    if (dx !== 0) onDrag(dx);
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    last.current = undefined;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") onDrag(-step);
    else if (e.key === "ArrowRight") onDrag(step);
    else if (e.key === "Home") onReset();
    else return;
    e.preventDefault();
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label}. Drag, or use the arrow keys. Double-click to reset.`}
      tabIndex={0}
      className="splitter hidden shrink-0 lg:block"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={onReset}
      onKeyDown={key}
    />
  );
}
