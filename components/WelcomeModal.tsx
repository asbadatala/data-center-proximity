"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { WELCOME_DISMISSED_KEY, WELCOME_DISMISSED_VALUE } from "@/lib/locate";
import { DialogClose } from "./CloseButton";

type Props = {
  onFind: () => void;
  onExplore: () => void;
};

function rememberChoice() {
  try {
    localStorage.setItem(WELCOME_DISMISSED_KEY, WELCOME_DISMISSED_VALUE);
  } catch {
    return;
  }
}

function wrapTab(e: KeyboardEvent<HTMLDialogElement>) {
  if (e.key !== "Tab") return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
  const [first, last] = [items[0], items.at(-1)];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last?.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first?.focus();
  }
}

const primary =
  "inline-flex min-h-11 w-full items-center justify-center rounded-full bg-blue-600 px-4 text-center text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";
const secondary =
  "inline-flex min-h-11 w-full items-center justify-center rounded-full px-4 text-center text-sm font-medium text-neutral-700 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-neutral-200 dark:hover:bg-neutral-800";

export default function WelcomeModal({ onFind, onExplore }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const hiding = useRef(false);

  useEffect(() => {
    const dialog = ref.current!;
    hiding.current = false;
    dialog.showModal();
    dialog.focus();
    return () => {
      hiding.current = true;
      dialog.close();
    };
  }, []);

  function explore() {
    rememberChoice();
    onExplore();
  }

  function find() {
    rememberChoice();
    onFind();
  }

  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby="welcome-title"
      aria-describedby="welcome-copy"
      tabIndex={-1}
      onClose={() => {
        if (hiding.current || ref.current?.open) return;
        rememberChoice();
        onExplore();
      }}
      onClick={(e) => e.target === e.currentTarget && explore()}
      onKeyDown={wrapTab}
      className="detail-dialog fixed inset-x-0 top-auto bottom-0 m-0 flex h-fit max-h-[min(calc(100dvh-1.5rem),32rem)] w-full max-w-none flex-col overflow-y-auto overscroll-contain rounded-t-3xl bg-white p-0 text-neutral-900 shadow-2xl outline-none backdrop:bg-black/40 not-open:hidden md:inset-0 md:m-auto md:w-[min(92vw,420px)] md:rounded-3xl dark:bg-neutral-900 dark:text-neutral-100"
    >
      <div className="px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:px-7 md:pt-7 md:pb-7">
        <div className="flex items-start gap-3">
          <h2 id="welcome-title" className="min-w-0 flex-1 text-base leading-snug font-semibold text-balance md:text-lg">
            Welcome to How Close
          </h2>
          <DialogClose onClose={explore} className="-mt-2 -mr-2" />
        </div>
        <p id="welcome-copy" className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
          See how far any US address is from a data center. Search an address, or hover or tap a dot for a summary.
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <button type="button" onClick={find} className={primary}>
            Find data centers near me
          </button>
          <button type="button" onClick={explore} className={secondary}>
            Let me explore first
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
