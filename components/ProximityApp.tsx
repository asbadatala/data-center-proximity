"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { DATA_CENTER_STATUSES, isDisputed, type DataCenter, type DataCenterStatus } from "@/lib/domain";
import StatusFilter from "./StatusFilter";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 bg-neutral-100" />,
});

export default function ProximityApp({ dataCenters }: { dataCenters: DataCenter[] }) {
  const [statuses, setStatuses] = useState<Set<DataCenterStatus>>(() => new Set(DATA_CENTER_STATUSES));
  const [disputedOnly, setDisputedOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [bottomInset, setBottomInset] = useState(0);
  const panelRef = useRef<HTMLElement>(null);

  const visible = useMemo(
    () => dataCenters.filter((d) => statuses.has(d.status) && (!disputedOnly || isDisputed(d.reception))),
    [dataCenters, statuses, disputedOnly],
  );

  const counts = useMemo(() => {
    const c = Object.fromEntries(DATA_CENTER_STATUSES.map((s) => [s, 0])) as Record<DataCenterStatus, number>;
    for (const d of dataCenters) c[d.status]++;
    return c;
  }, [dataCenters]);
  const disputedCount = useMemo(() => dataCenters.filter((d) => isDisputed(d.reception)).length, [dataCenters]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const desktop = window.matchMedia("(min-width: 768px)");
    const update = () => setBottomInset(desktop.matches ? 0 : panel.offsetHeight);
    const observer = new ResizeObserver(update);
    observer.observe(panel);
    desktop.addEventListener("change", update);
    return () => {
      observer.disconnect();
      desktop.removeEventListener("change", update);
    };
  }, []);

  function toggleStatus(s: DataCenterStatus) {
    setStatuses((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });
  }

  function select(id: string) {
    setSelectedId(id);
    setExpanded(true);
  }

  return (
    <div className="relative h-dvh w-full overflow-hidden md:flex">
      <aside
        ref={panelRef}
        className={`absolute inset-x-0 bottom-0 z-10 flex flex-col rounded-t-2xl bg-white shadow-[0_-4px_24px_rgba(0,0,0,0.18)] transition-[height] duration-200 md:static md:h-full md:w-[400px] md:shrink-0 md:rounded-none md:border-r md:border-neutral-200 md:shadow-none ${
          expanded ? "h-[62dvh]" : "h-44"
        }`}
      >
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          aria-expanded={expanded}
          aria-label={expanded ? "Show less" : "Show more"}
          className="flex h-11 w-full shrink-0 items-center justify-center md:hidden"
        >
          <span aria-hidden className="h-1.5 w-12 rounded-full bg-neutral-300" />
        </button>
        <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pb-6 md:pt-5">
          <header>
            <h1 className="text-lg font-semibold leading-tight">How far is this home from a data center?</h1>
            <p className="mt-1 text-sm text-neutral-600">
              Straight-line distance to data center sites in Northern Virginia. {visible.length} of {dataCenters.length} sites
              shown.
            </p>
          </header>

          <StatusFilter
            selected={statuses}
            counts={counts}
            disputedOnly={disputedOnly}
            disputedCount={disputedCount}
            onToggle={toggleStatus}
            onDisputedOnlyChange={setDisputedOnly}
          />
        </div>
      </aside>

      <main className="absolute inset-0 md:relative md:flex-1">
        <MapView
          dataCenters={visible}
          selectedId={selectedId}
          onSelect={select}
          focus={null}
          bottomInset={bottomInset}
        />
      </main>
    </div>
  );
}
