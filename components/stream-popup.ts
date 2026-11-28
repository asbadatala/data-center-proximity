/** Assessment unit id, so two segments that share a stream name can be told apart. */
export function segmentLabel(id: string): string {
  return `Segment ${id}`;
}

/** Hides or shows the MapLibre popup that holds the stream card. The card stays mounted, so focus can return to it. */
export function setStreamPopupHidden(hidden: boolean, root: ParentNode = document): void {
  const popup = root.querySelector("[data-testid=stream-popup]")?.closest(".maplibregl-popup");
  if (popup && "hidden" in popup) (popup as { hidden: boolean }).hidden = hidden;
}
