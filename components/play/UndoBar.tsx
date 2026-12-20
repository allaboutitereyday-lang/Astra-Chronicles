"use client";

import React, { useEffect, useRef, useState } from "react";
import { RotateCcw, X } from "lucide-react";

const VISIBLE_MS = 10_000;

export interface UndoBarProps {
  /** What just happened, e.g. "Message deleted". */
  message: string;
  /** Optional second part, e.g. "6 later messages removed". */
  detail?: string;
  onUndo: () => void;
  onDismiss: () => void;
}

/**
 * Offers to reverse a destructive story action (delete, rewind) for a few seconds.
 * The timer pauses while the pointer or keyboard focus is on the bar. If the button
 * that triggered the action vanished with it, focus moves to Undo so keyboard players
 * keep their place.
 */
export function UndoBar({ message, detail, onUndo, onDismiss }: UndoBarProps) {
  const [paused, setPaused] = useState(false);
  const undoRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (paused) return;
    const t = setTimeout(onDismiss, VISIBLE_MS);
    return () => clearTimeout(t);
  }, [paused, onDismiss, message, detail]);

  useEffect(() => {
    if (typeof document !== "undefined" && (!document.activeElement || document.activeElement === document.body)) {
      undoRef.current?.focus({ preventScroll: true });
    }
  }, [message, detail]);

  return (
    <div className="fixed inset-x-0 bottom-[calc(7rem+env(safe-area-inset-bottom,0px))] z-[80] flex justify-center px-3 pointer-events-none">
      <div
        role="status"
        aria-live="polite"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") onDismiss();
        }}
        className="pointer-events-auto flex items-center gap-3 max-w-md w-full sm:w-auto pl-4 pr-2 py-2 rounded-xl bg-zinc-950/95 border border-white/15 shadow-2xl text-sm text-zinc-100"
      >
        <p className="flex-1 min-w-0">
          <span className="font-semibold">{message}</span>
          {detail && <span className="text-zinc-300">. {detail}</span>}
        </p>
        <button
          ref={undoRef}
          type="button"
          onClick={onUndo}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-zinc-950 font-semibold hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-400 cursor-pointer shrink-0"
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          Undo
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-rose-400 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
