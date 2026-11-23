"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { nearestSnap, snapHeights, stepSnap, tapSnap, type Snap, type SnapHeights } from "@/lib/sheet";

type Props = {
  snap: Snap;
  onSnapChange: (snap: Snap) => void;
  /** Height the panel covers at the bottom of the map: 0 on desktop. */
  onInsetChange: (px: number) => void;
  header: ReactNode;
  scrollRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
};

// Pointer travel that turns a tap on the handle into a drag.
const DRAG_SLOP_PX = 6;

/** Sidebar from md up; below that, a bottom sheet with peek, half and full heights. */
export default function Sheet({ snap, onSnapChange, onInsetChange, header, scrollRef, children }: Props) {
  const asideRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const [heights, setHeights] = useState<SnapHeights | null>(null);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const drag = useRef<{ y: number; h: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    const aside = asideRef.current!;
    const head = headerRef.current!;
    const desktop = window.matchMedia("(min-width: 768px)");
    const measure = () => {
      setHeights(snapHeights(window.innerHeight, head.offsetTop + head.offsetHeight));
      onInsetChange(desktop.matches ? 0 : aside.offsetHeight);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(aside);
    observer.observe(head);
    window.addEventListener("resize", measure);
    desktop.addEventListener("change", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      desktop.removeEventListener("change", measure);
    };
  }, [onInsetChange]);

  const style = heights ? ({ "--sheet-h": `${dragHeight ?? heights[snap]}px` } as CSSProperties) : undefined;

  return (
    <aside
      ref={asideRef}
      data-snap={snap}
      style={style}
      className={`absolute inset-x-0 bottom-0 z-20 flex h-(--sheet-h) flex-col overflow-hidden rounded-t-3xl bg-white shadow-[0_-8px_32px_rgba(0,0,0,0.16)] [--sheet-h:50dvh] md:static md:h-full md:w-[420px] md:shrink-0 md:rounded-none md:border-r md:border-neutral-200 md:shadow-none dark:bg-neutral-950 dark:md:border-neutral-800 ${
        dragHeight === null ? "transition-[height] duration-300 ease-out motion-reduce:transition-none" : ""
      }`}
    >
      <button
        type="button"
        aria-label={snap === "full" ? "Collapse panel" : "Expand panel"}
        onClick={() => {
          if (suppressClick.current) suppressClick.current = false;
          else onSnapChange(tapSnap(snap));
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          onSnapChange(stepSnap(snap, e.key === "ArrowUp" ? 1 : -1));
        }}
        onPointerDown={(e) => {
          drag.current = { y: e.clientY, h: asideRef.current!.offsetHeight, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || !heights) return;
          if (Math.abs(e.clientY - d.y) > DRAG_SLOP_PX) d.moved = true;
          if (d.moved) setDragHeight(Math.min(Math.max(d.h + d.y - e.clientY, heights.peek), heights.full));
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          if (d?.moved && heights && dragHeight !== null) {
            suppressClick.current = true;
            onSnapChange(nearestSnap(heights, dragHeight));
          }
          setDragHeight(null);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDragHeight(null);
        }}
        className="flex h-11 w-full shrink-0 touch-none items-center justify-center md:hidden"
      >
        <span aria-hidden className="h-1.5 w-10 rounded-full bg-neutral-300 dark:bg-neutral-700" />
      </button>
      <div ref={headerRef} className="shrink-0 px-4 pb-3 md:pt-6">
        {header}
      </div>
      <div
        ref={scrollRef}
        onFocus={() => snap === "peek" && onSnapChange("half")}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6"
      >
        {children}
      </div>
    </aside>
  );
}
