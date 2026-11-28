"use client";

import Tooltip from "./Tooltip";

const icon = (
  <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

/** The 44px round X on a dialog. Callers add a margin when the control sits in a header. */
export const dialogCloseClass =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100";

type ButtonProps = {
  onClose: () => void;
  className?: string;
  /** Map popups mark the control so a test can tell it from the dialog's. */
  popup?: boolean;
};

/** The round close control shared by dialogs and map popups. */
export function CloseButton({ onClose, className = dialogCloseClass, popup = false }: ButtonProps) {
  return (
    <button type="button" aria-label="Close" onClick={onClose} className={className} {...(popup ? { "data-popup-close": true } : {})}>
      {icon}
    </button>
  );
}

/** Dialog header control: the round X plus its tooltip. */
export function DialogClose({ onClose, className }: { onClose: () => void; className?: string }) {
  return (
    <Tooltip label="Close">
      <CloseButton onClose={onClose} className={className ? `${dialogCloseClass} ${className}` : dialogCloseClass} />
    </Tooltip>
  );
}
