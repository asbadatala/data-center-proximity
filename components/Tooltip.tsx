"use client";

import { useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from "react";

export type TooltipSide = "bottom" | "top" | "left";

const bubble =
  "pointer-events-none absolute z-50 w-max max-w-56 rounded-md bg-neutral-900 px-2 py-1 text-xs font-medium text-neutral-50 shadow-md dark:bg-neutral-100 dark:text-neutral-900";

const place: Record<TooltipSide, string> = {
  bottom: "top-full left-1/2 mt-1.5 -translate-x-1/2",
  top: "bottom-full left-1/2 mb-1.5 -translate-x-1/2",
  left: "right-full top-1/2 mr-1.5 -translate-y-1/2",
};

function wrapClass(className?: string) {
  const extra = className ?? "";
  const positioned = /\b(absolute|fixed|sticky)\b/.test(extra);
  const base = positioned ? extra : `relative inline-flex ${extra}`.trim();
  return /\bpointer-events-/.test(base) ? base : `${base} pointer-events-auto`;
}

/**
 * A short label for an icon button. It opens on hover and keyboard focus.
 * A tap does not open it, so a touch screen can't leave it stuck.
 * The button keeps its own accessible name; this text repeats it, so it is not also aria-describedby.
 */
export default function Tooltip({
  label,
  side = "bottom",
  className,
  children,
}: {
  label: string;
  side?: TooltipSide;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const fromTouch = useRef(false);

  function onPointerEnter(e: PointerEvent<HTMLSpanElement>) {
    if (e.pointerType === "touch") return;
    setOpen(true);
  }

  function onPointerLeave(e: PointerEvent<HTMLSpanElement>) {
    if (e.pointerType === "touch") return;
    setOpen(false);
  }

  function onPointerDown(e: PointerEvent<HTMLSpanElement>) {
    if (e.pointerType !== "touch") return;
    fromTouch.current = true;
    setOpen(false);
  }

  function onFocus(e: FocusEvent<HTMLSpanElement>) {
    if (fromTouch.current) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.matches(":focus-visible")) setOpen(true);
  }

  function onBlur() {
    fromTouch.current = false;
    setOpen(false);
  }

  return (
    <span
      className={wrapClass(className)}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onPointerDown={onPointerDown}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {children}
      {open && (
        <span role="tooltip" className={`${bubble} ${place[side]}`}>
          {label}
        </span>
      )}
    </span>
  );
}

/** The same hover and keyboard-focus tooltip for a button the map library created. */
export function bindTooltip(button: HTMLButtonElement, label: string, side: TooltipSide = "left") {
  if (getComputedStyle(button).position === "static") button.style.position = "relative";
  button.removeAttribute("title");
  const tip = document.createElement("span");
  tip.setAttribute("role", "tooltip");
  tip.className = `${bubble} ${place[side]}`;
  tip.textContent = label;
  tip.hidden = true;
  button.append(tip);

  let fromTouch = false;
  const show = () => {
    tip.hidden = false;
  };
  const hide = () => {
    tip.hidden = true;
  };
  const onEnter = (e: globalThis.PointerEvent) => {
    if (e.pointerType !== "touch") show();
  };
  const onLeave = (e: globalThis.PointerEvent) => {
    if (e.pointerType !== "touch") hide();
  };
  const onDown = (e: globalThis.PointerEvent) => {
    if (e.pointerType !== "touch") return;
    fromTouch = true;
    hide();
  };
  const onFocus = () => {
    if (!fromTouch && button.matches(":focus-visible")) show();
  };
  const onBlur = () => {
    fromTouch = false;
    hide();
  };
  button.addEventListener("pointerenter", onEnter);
  button.addEventListener("pointerleave", onLeave);
  button.addEventListener("pointerdown", onDown);
  button.addEventListener("focus", onFocus);
  button.addEventListener("blur", onBlur);
  return () => {
    button.removeEventListener("pointerenter", onEnter);
    button.removeEventListener("pointerleave", onLeave);
    button.removeEventListener("pointerdown", onDown);
    button.removeEventListener("focus", onFocus);
    button.removeEventListener("blur", onBlur);
    tip.remove();
  };
}
