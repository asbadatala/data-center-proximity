import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import ProximityApp from "@/components/ProximityApp";
import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";
import { ADDRESS_PARAM, cleanAddress } from "@/lib/share";

const DESCRIPTION = "Straight-line distance from this address to the nearest data center, with air permits and air quality nearby.";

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
    openGraph: { type: "website", siteName: "Data Center Proximity", title, description: DESCRIPTION, images: [image] },
    twitter: { card: "summary_large_image", title, description: DESCRIPTION, images: [{ url: image.url, alt: image.alt }] },
  };
}

// Metadata reads the request's query, which the static page shell doesn't, so say the deferral is intended.
async function DeferredMetadata() {
  await connection();
  return null;
}

export default function Home() {
  return (
    <>
      <ProximityApp dataCenters={dataCenters as DataCenter[]} />
      <Suspense>
        <DeferredMetadata />
      </Suspense>
    </>
  );
}
