"use client";

import { useLayoutEffect, useRef, useState } from "react";

/** Layout in CSS pixels: room on the left for the y ticks, below for the years, right for the limit label. The latest
 * value is in the row above the chart, so the line's end is not labeled. */
const H = 112;
const PAD = { top: 10, right: 44, bottom: 20, left: 28 };
/** Drawn before the first measurement, so server HTML and the first paint have a sensible size. */
const DEFAULT_WIDTH = 320;
/** A limit this far above the highest value would squash the line flat, so it is named in the caption instead. */
const LIMIT_IN_VIEW = 1.6;

// Validated with the dataviz palette checks: inside the lightness band and over the chroma floor on each surface.
const LINE = "stroke-[#0d9488] dark:stroke-[#16a896]";
const DOT = "fill-[#0d9488] dark:fill-[#16a896]";
const SURFACE = "stroke-white dark:stroke-neutral-900";
const GRID = "stroke-neutral-100 dark:stroke-neutral-800";
const LIMIT = "stroke-neutral-400 dark:stroke-neutral-500";
const TEXT = "fill-neutral-500 dark:fill-neutral-400 text-[10px] tabular-nums";

/** Round tick values covering [lo, hi]: the finest step of 1, 2 or 5 times a power of ten that needs at most `count` + 1 gaps. */
export function niceTicks(lo: number, hi: number, count = 3): number[] {
  const span = Math.max(hi - lo, 1e-9);
  const pow = 10 ** Math.floor(Math.log10(span / count));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => span / s <= count + 1)!;
  const ticks: number[] = [];
  for (let t = Math.floor(lo / step) * step; t <= hi + step / 2; t += step) ticks.push(Number(t.toFixed(10)));
  return ticks.at(-1)! < hi ? [...ticks, ticks.at(-1)! + step] : ticks;
}

/** What the chart's y axis spans: from zero, up past the values and, when it is near enough to matter, the limit. */
export function trendDomain(values: readonly (number | null)[], limit: number) {
  const known = values.filter((v): v is number => v !== null);
  const hi = Math.max(...known);
  const showLimit = limit <= hi * LIMIT_IN_VIEW;
  const ticks = niceTicks(0, Math.max(hi, showLimit ? limit : 0) * 1.08);
  return { ticks, top: ticks.at(-1)!, showLimit };
}

type Props = {
  /** Annual means, oldest first. Null for a year the monitor didn't report. */
  values: (number | null)[];
  from: number;
  limit: number;
  unit: string;
  /** "PM2.5 yearly average", for the chart's accessible name and its table. */
  label: string;
  /** "2021–2025: about the same (7.4 to 6.8)", read out with the chart's name. Not shown. */
  summary?: string;
};

/**
 * A pollutant's yearly averages as a line on a zero-based axis, with the annual limit as a labeled reference line
 * when it is close enough to read against. Hovering, or focusing and pressing the arrow keys, shows one year's
 * value. The same numbers are in a visually hidden table, so nothing is reachable only by pointer.
 */
export default function TrendChart({ values, from, limit, unit, label, summary }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [active, setActive] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => el.clientWidth && setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { ticks, top, showLimit } = trendDomain(values, limit);
  const plotW = width - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (values.length === 1 ? plotW / 2 : (i / (values.length - 1)) * plotW);
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const points = values.map((v, i) => (v === null ? null : { i, v, x: x(i), y: y(v) }));
  const known = points.filter((p): p is NonNullable<typeof p> => p !== null);
  // A gap year breaks the line, so a missing year never looks measured.
  const segments: (typeof known)[] = [[]];
  for (const p of points) {
    if (p === null) segments.push([]);
    else segments.at(-1)!.push(p);
  }
  const last = known.at(-1)!;
  const shown = active !== null ? points[active] : null;

  const nearest = (clientX: number) => {
    const left = box.current!.getBoundingClientRect().left;
    const step = values.length > 1 ? plotW / (values.length - 1) : plotW;
    return Math.max(0, Math.min(values.length - 1, Math.round((clientX - left - PAD.left) / step)));
  };
  const fmt = (v: number) => v.toFixed(1);

  return (
    <div ref={box} className="relative mt-2" data-testid="trend-chart">
      <svg
        role="img"
        aria-label={`${label}, ${from} to ${from + values.length - 1}. ${summary ? `${summary}. ` : ""}Values are in the table below.`}
        width={width}
        height={H}
        tabIndex={0}
        className="block touch-pan-y overflow-visible rounded-md outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        onPointerMove={(e) => setActive(nearest(e.clientX))}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive((a) => a ?? known.at(-1)!.i)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          setActive((a) => Math.max(0, Math.min(values.length - 1, (a ?? last.i) + (e.key === "ArrowLeft" ? -1 : 1))));
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className={GRID} strokeWidth={1} />
            <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className={TEXT}>
              {t}
            </text>
          </g>
        ))}
        {showLimit && (
          <g data-testid="trend-limit">
            <line x1={PAD.left} x2={width - PAD.right} y1={y(limit)} y2={y(limit)} className={LIMIT} strokeWidth={1} strokeDasharray="4 3" />
            <text x={width - PAD.right + 4} y={y(limit)} dy="0.32em" className={TEXT}>
              Limit {limit}
            </text>
          </g>
        )}
        {values.map((_, i) => (
          <text key={i} x={x(i)} y={H - 4} textAnchor="middle" className={TEXT}>
            {from + i}
          </text>
        ))}
        {shown && <line x1={shown.x} x2={shown.x} y1={PAD.top} y2={PAD.top + plotH} className={LIMIT} strokeWidth={1} />}
        {segments
          .filter((s) => s.length > 1)
          .map((s) => (
            <polyline
              key={s[0].i}
              points={s.map((p) => `${p.x},${p.y}`).join(" ")}
              fill="none"
              className={LINE}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
        {known.map((p) => (
          <circle key={p.i} cx={p.x} cy={p.y} r={p === last || p.i === active ? 4.5 : 3.5} className={`${DOT} ${SURFACE}`} strokeWidth={2} />
        ))}
      </svg>
      {active !== null && (
        <p
          aria-live="polite"
          data-testid="trend-readout"
          className="pointer-events-none absolute -top-1 rounded-md bg-neutral-900 px-2 py-1 text-xs whitespace-nowrap text-neutral-50 shadow-md dark:bg-neutral-100 dark:text-neutral-900"
          style={{ left: Math.min(Math.max(x(active) - 40, 0), width - 96) }}
        >
          <span className="font-semibold tabular-nums">{shown ? `${fmt(shown.v)} ${unit}` : "No reading"}</span>
          <span className="opacity-75"> · {from + active}</span>
        </p>
      )}
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {values.map((v, i) => (
            <tr key={i}>
              <th scope="row">{from + i}</th>
              <td>{v === null ? "No reading" : `${fmt(v)} ${unit}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
