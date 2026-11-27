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
    let retry = 0;
    let timer = 0;
    const load = () => {
      loadSiteDetail(site).then(
        (dc) => {
          if (!cancelled) setLoaded({ id: site.id, detail: { status: "ok", dc } });
        },
        () => {
          if (cancelled) return;
          // The first try on a phone can fail (a dropped cookie, a cancelled request). One more, then stop.
          if (retry < 1) {
            retry += 1;
            timer = window.setTimeout(load, 0);
            return;
          }
          setLoaded({ id: site.id, detail: { status: "error" } });
        },
      );
    };
    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [site]);
  return loaded?.id === site.id ? loaded.detail : LOADING;
}
