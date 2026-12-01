import React, { useState } from 'react';

interface GapResizerProps {
  onDragStart?: () => number;
  onDragDelta: (dx: number, startVal: number) => void;
  title?: string;
}

export const GapResizer: React.FC<GapResizerProps> = ({ onDragStart, onDragDelta, title }) => {
  const [dragging, setDragging] = useState(false);

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setDragging(true);
    const startX = e.clientX;
    const initialVal = onDragStart ? onDragStart() : 0;

    const onMove = (ev: MouseEvent) => {
      onDragDelta(ev.clientX - startX, initialVal);
    };

    const onUp = () => {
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
