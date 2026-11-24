import { ImageResponse } from "next/og";
import { DISTANCE_BAND_COLORS, STATUS_LABELS } from "./domain";
import type { OgHeadline } from "./og-headline";

export const OG_SIZE = { width: 1200, height: 630 };

const INK = "#171717";
const MUTED = "#6b6b66";
const PAPER = "#f4f3ee";

// Ring radii, in px, from the pin out to the over-5-miles band; the map's own band colors.
const RINGS = [34, 74, 120, 168, 214, 262];

/** A repeatable scatter of dots per band, the way the map shows homes. */
function dots() {
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: { x: number; y: number; r: number; color: string; band: number }[] = [];
  RINGS.forEach((outer, band) => {
    const inner = band === 0 ? 14 : RINGS[band - 1] + 6;
    const count = [5, 9, 14, 20, 26, 30][band];
    for (let i = 0; i < count; i++) {
      const angle = next() * Math.PI * 2;
      const radius = inner + next() * (outer - 6 - inner);
      out.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, r: 5.5 + next() * 2, color: DISTANCE_BAND_COLORS[band], band });
    }
  });
  return out;
}

const SCATTER = dots();

function Rings({ highlight }: { highlight: number | null }) {
  const size = RINGS[RINGS.length - 1] * 2 + 8;
  const c = size / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {RINGS.map((r) => (
        <circle key={r} cx={c} cy={c} r={r} fill="none" stroke="#d9d7cf" strokeWidth={2} />
      ))}
      {SCATTER.map((d, i) => (
        <circle
          key={i}
          cx={c + d.x}
          cy={c + d.y}
          r={d.r}
          fill={d.color}
          opacity={highlight === null || highlight === d.band ? 0.95 : 0.35}
        />
      ))}
      <circle cx={c} cy={c} r={15} fill="#ffffff" />
      <circle cx={c} cy={c} r={11} fill={INK} />
    </svg>
  );
}

const Label = ({ children }: { children: string }) => (
  <div style={{ fontSize: 24, letterSpacing: 3, textTransform: "uppercase", color: MUTED, fontWeight: 700 }}>{children}</div>
);

function Frame({ children, highlight }: { children: React.ReactNode; highlight: number | null }) {
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", background: PAPER, color: INK, position: "relative", overflow: "hidden" }}>
      <div style={{ display: "flex", position: "absolute", right: -70, top: 53 }}>
        <Rings highlight={highlight} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 700, padding: "64px 0 56px 72px" }}>
        {children}
      </div>
    </div>
  );
}

const Wordmark = () => <Label>Data Center Proximity</Label>;

function clip(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function Site({ siteCount }: { siteCount: number }) {
  return (
    <Frame highlight={null}>
      <Label>Northern Virginia</Label>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 84, fontWeight: 700, lineHeight: 1.02, letterSpacing: -2 }}>How far is your home from a data center?</div>
        <div style={{ fontSize: 30, lineHeight: 1.35, color: MUTED, marginTop: 28, maxWidth: 560 }}>
          {`Straight-line distance to the nearest of ${siteCount} sites, with air permits and air quality nearby.`}
        </div>
      </div>
      <Wordmark />
    </Frame>
  );
}

function Result({ headline }: { headline: Extract<OgHeadline, { kind: "nearest" }> }) {
  const [value, unit] = headline.milesText.split(" ");
  const address = clip(headline.address, 60);
  return (
    <Frame highlight={headline.band}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <Label>Data Center Proximity</Label>
        <div style={{ display: "flex", fontSize: 34, lineHeight: 1.2, marginTop: 22 }}>{address}</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", alignItems: "baseline" }}>
          <div style={{ fontSize: 168, letterSpacing: -6, lineHeight: 1 }}>{value}</div>
          <div style={{ fontSize: 52, marginLeft: 16, color: MUTED }}>{unit}</div>
        </div>
        <div style={{ fontSize: 32, color: MUTED }}>to the nearest data center</div>
        <div style={{ fontSize: 38, lineHeight: 1.15, marginTop: 26 }}>{clip(headline.site.name, 56)}</div>
        <div style={{ fontSize: 28, color: MUTED, marginTop: 10 }}>{STATUS_LABELS[headline.site.status]}</div>
        <div style={{ fontSize: 28, marginTop: 6 }}>{headline.within}</div>
      </div>
    </Frame>
  );
}

function Outside({ address }: { address: string }) {
  return (
    <Frame highlight={null}>
      <Label>Northern Virginia</Label>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 40, fontWeight: 700, lineHeight: 1.2 }}>{clip(address, 64)}</div>
        <div style={{ fontSize: 48, fontWeight: 700, lineHeight: 1.1, marginTop: 24 }}>Outside the area this tool covers</div>
        <div style={{ fontSize: 28, color: MUTED, marginTop: 20 }}>Loudoun, Fairfax, Prince William, Manassas and Manassas Park.</div>
      </div>
      <Wordmark />
    </Frame>
  );
}

export function ogImage(headline: OgHeadline, siteCount: number, headers?: Record<string, string>) {
  const element =
    headline.kind === "nearest" ? <Result headline={headline} /> : headline.kind === "outside" ? <Outside address={headline.address} /> : <Site siteCount={siteCount} />;
  return new ImageResponse(element, { ...OG_SIZE, headers });
}
