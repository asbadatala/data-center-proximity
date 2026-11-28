"use client";

import type { ReactNode } from "react";
import { CloseButton } from "./CloseButton";
import Tooltip from "./Tooltip";

/** Width and ink shared by the data-center pin card and the stream card. */
export const popupCard = "w-[min(17rem,calc(100vw-4rem))] text-neutral-900 dark:text-neutral-100";

export const popupTitle = "leading-snug font-semibold text-balance";

export const popupMeta = "text-sm leading-snug text-neutral-600 dark:text-neutral-300";

/** The text button under a popup's summary. The visible word is "Details". */
export const popupDetails =
  "mt-1 inline-flex min-h-10 items-center text-left text-sm font-medium text-blue-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-blue-300";

const closeButton =
  "inline-flex size-11 items-center justify-center rounded-full text-neutral-600 hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-neutral-300 dark:hover:bg-white/10";

/** The circular close control on a map popup. */
export function PopupClose({ onClose }: { onClose: () => void }) {
  return (
    <Tooltip label="Close" side="left" className="absolute top-0 right-0 z-10">
      <CloseButton onClose={onClose} popup className={closeButton} />
    </Tooltip>
  );
}

/** The card and its close button. Both map popups render inside this. */
export function PopupFrame({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <div className="relative">
      {children}
      <PopupClose onClose={onClose} />
    </div>
  );
}
