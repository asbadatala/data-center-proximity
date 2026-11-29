"use client";

import { useId, useState, type FocusEvent, type ReactNode } from "react";

/**
 * An info icon whose note opens on hover, keyboard focus, or a tap, since a phone has no hover. Escape closes the
 * note before it closes the dialog. The note describes the button even while hidden, so a screen reader hears it.
 * The note can hold a link: the pointer and focus can move into it without it closing.
 * With `align="row"` the note spans the nearest positioned ancestor instead of hanging off the icon, so it stays
 * inside a narrow, scrolling panel that would clip it. That ancestor needs `relative`.
 */
export default function InfoTip({ label, align = "left", children }: { label: string; align?: "left" | "right" | "row"; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  // Leaving for somewhere inside the icon or its note keeps it open.
  const blur = (e: FocusEvent<HTMLElement>) => {
    if (!e.currentTarget.closest("[data-infotip]")?.contains(e.relatedTarget as Node | null)) setOpen(false);
  };
  return (
    <span
      data-infotip
      className={align === "row" ? "inline-flex" : "relative inline-flex"}
      onPointerEnter={(e) => e.pointerType !== "touch" && setOpen(true)}
      onPointerLeave={(e) => e.pointerType !== "touch" && setOpen(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        aria-expanded={open}
        onClick={(e) => {
          // Inside a label, a click would also toggle its checkbox.
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && setOpen(true)}
        onBlur={blur}
        className="-m-3 inline-flex size-11 items-center justify-center rounded-full text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-100"
      >
        <svg aria-hidden viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="8" cy="8" r="6.5" />
          <path d="M8 7.25v4M8 4.75v.01" strokeLinecap="round" />
        </svg>
      </button>
      <span
        id={id}
        role="tooltip"
        hidden={!open}
        onBlur={blur}
        onClick={(e) => e.stopPropagation()}
        className={`absolute top-full ${align === "row" ? "inset-x-2 mt-0" : `${align === "right" ? "right-0" : "left-0"} mt-2 w-56`} z-10 rounded-md before:absolute before:inset-x-0 before:-top-2 before:h-2 before:content-[''] bg-neutral-900 px-2.5 py-1.5 text-xs font-medium text-neutral-50 shadow-md dark:bg-neutral-100 dark:text-neutral-900`}
      >
        {children}
      </span>
    </span>
  );
}
