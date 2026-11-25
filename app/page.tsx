import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { preload } from "react-dom";
import ProximityApp from "@/components/ProximityApp";
import { ADDRESS_PARAM, cleanAddress } from "@/lib/share";
import { SITE_NAME } from "@/lib/site";
import { PINS_URL } from "@/lib/sites";

const DESCRIPTION = "Straight-line distance from this address to the nearest data center, with air quality nearby.";

// A shared result carries its address in the URL, so its link preview does too.
export async function generateMetadata({ searchParams }: PageProps<"/">): Promise<Metadata> {
  const raw = (await searchParams)[ADDRESS_PARAM];
  const q = cleanAddress(typeof raw === "string" ? raw : null);
  if (!q) return {};
  const title = `Nearest data center to ${q}`;
  const image = { url: `/og/result?${new URLSearchParams({ q })}`, width: 1200, height: 630, alt: `How far ${q} is from the nearest data center` };
  return {
    title,
    description: DESCRIPTION,
    robots: { index: false },
    openGraph: { type: "website", siteName: SITE_NAME, title, description: DESCRIPTION, images: [image] },
    twitter: { card: "summary_large_image", title, description: DESCRIPTION, images: [{ url: image.url, alt: image.alt }] },
  };
}

// Metadata reads the request's query, which the static page shell doesn't, so say the deferral is intended.
async function DeferredMetadata() {
  await connection();
  return null;
}

export default function Home() {
  // The map's sites are a static file the app fetches; start it with the HTML instead of after the scripts run.
  preload(PINS_URL, { as: "fetch", crossOrigin: "anonymous" });
  return (
    <>
      <ProximityApp />
      <Suspense>
        <DeferredMetadata />
      </Suspense>
    </>
  );
}
