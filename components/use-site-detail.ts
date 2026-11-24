import { useEffect, useState } from "react";
import type { DataCenter, SitePin } from "@/lib/domain";
import { loadSiteDetail } from "@/lib/sites";

export type SiteDetail = { status: "loading" } | { status: "ok"; dc: DataCenter } | { status: "error" };

const LOADING: SiteDetail = { status: "loading" };

/** A site's full record from its state's file, which is fetched the first time any site in that state is shown. */
export function useSiteDetail(site: SitePin): SiteDetail {
  const [loaded, setLoaded] = useState<{ id: string; detail: SiteDetail } | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadSiteDetail(site).then(
      (dc) => !cancelled && setLoaded({ id: site.id, detail: { status: "ok", dc } }),
      () => !cancelled && setLoaded({ id: site.id, detail: { status: "error" } }),
    );
    return () => {
      cancelled = true;
    };
  }, [site]);
  return loaded?.id === site.id ? loaded.detail : LOADING;
}
