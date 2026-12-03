import React, { useRef, useState } from 'react';

interface GapResizerProps {
  onDragStart?: () => number;
  onDragDelta: (dx: number, startVal: number) => void;
  title?: string;
}

export const GapResizer: React.FC<GapResizerProps> = ({ onDragStart, onDragDelta, title }) => {
  const [dragging, setDragging] = useState(false);
  const rafRef = useRef<number | null>(null);
  const latestDxRef = useRef(0);

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setDragging(true);
    const startX = e.clientX;
    const initialVal = onDragStart ? onDragStart() : 0;

    const onMove = (ev: MouseEvent) => {
      latestDxRef.current = ev.clientX - startX;
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        onDragDelta(latestDxRef.current, initialVal);
      });
    };

    const onUp = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
        onDragDelta(latestDxRef.current, initialVal);
      }
      setDragging(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      className={`gap-resizer ${dragging ? 'dragging' : ''}`}
      onMouseDown={handleMouseDown}
      title={title ?? '拖拽调整宽度比例'}
    />
  );
};
