/**
 * Baris chat yang bisa digeser ke kiri untuk membuka tombol hapus.
 * Mendukung sentuhan dan mouse tanpa mengganggu gulir vertikal.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { Icon } from './Icons';

const MAX_OFFSET = 78;
/** Batas geser minimum agar aksi langsung jalan saat jari/mouse dilepas. */
const COMMIT_OFFSET = Math.round(MAX_OFFSET * 0.65);

export function SwipeToDelete({
  children,
  onDelete,
  disabled = false,
  className = '',
  deleteLabel = 'Hapus pesan',
  deleteText = 'Hapus',
  commitOnSwipe = false,
  onClick,
}: {
  children: ReactNode;
  onDelete: () => void;
  disabled?: boolean;
  className?: string;
  deleteLabel?: string;
  /** Teks tombol merah yang muncul saat baris digeser. */
  deleteText?: string;
  /** Geser lalu lepas langsung menjalankan aksi, tanpa perlu menekan tombol. */
  commitOnSwipe?: boolean;
  onClick?: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const offsetRef = useRef(0);
  const openRef = useRef(false);
  const movedRef = useRef(false);
  const dragRef = useRef<{ x: number; y: number; start: number; horizontal: boolean | null } | null>(null);
  const rowRef = useRef<HTMLDivElement>(null);

  function setOffsetValue(value: number) {
    offsetRef.current = value;
    setOffset(value);
  }

  function closeRow() {
    openRef.current = false;
    setOpen(false);
    setOffsetValue(0);
  }

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rowRef.current?.contains(event.target as Node)) closeRow();
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || event.button > 0) return;
    if ((event.target as HTMLElement).closest('.swipe-delete-btn')) return;
    movedRef.current = false;
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      start: openRef.current ? -MAX_OFFSET : 0,
      horizontal: null,
    };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (drag.horizontal === null) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      drag.horizontal = Math.abs(dx) > Math.abs(dy);
      if (!drag.horizontal) {
        dragRef.current = null;
        return;
      }
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
    }
    movedRef.current = true;
    const next = Math.min(0, Math.max(-MAX_OFFSET, drag.start + dx));
    setOffsetValue(next);
  }

  function finishDrag() {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    setDragging(false);
    if (drag.horizontal) {
      if (commitOnSwipe && offsetRef.current <= -COMMIT_OFFSET) {
        closeRow();
        onDelete();
        return;
      }
      const openNext = offsetRef.current <= -MAX_OFFSET / 2;
      openRef.current = openNext;
      setOpen(openNext);
      setOffsetValue(openNext ? -MAX_OFFSET : 0);
    }
  }

  function onContentClickCapture(event: ReactMouseEvent<HTMLDivElement>) {
    if (movedRef.current) {
      movedRef.current = false;
      event.stopPropagation();
      event.preventDefault();
      return;
    }
    if (openRef.current) {
      event.stopPropagation();
      event.preventDefault();
      closeRow();
    }
  }

  return (
    <div
      className={`swipe-row ${open ? 'open' : ''} ${dragging ? 'dragging' : ''} ${className}`}
      ref={rowRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
    >
      <button
        type="button"
        className="swipe-delete-btn"
        onClick={(event) => {
          event.stopPropagation();
          closeRow();
          onDelete();
        }}
        aria-label={deleteLabel}
        tabIndex={open ? 0 : -1}
      >
        <Icon name="trash" size={16} />
        <span>{deleteText}</span>
      </button>
      <div
        className="swipe-row-content"
        style={{
          transform: `translateX(${offset}px)`,
          transition: dragging ? 'none' : undefined,
        }}
        onClickCapture={onContentClickCapture}
        onClick={onClick}
      >
        {children}
      </div>
    </div>
  );
}
