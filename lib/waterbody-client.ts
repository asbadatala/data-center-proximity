import type { Waterbody } from "./attains";

const lookups = new Map<string, Promise<Waterbody>>();

/** One assessment unit, shared by every popup that asks for it. A failed request is forgotten so a retry can ask again. */
export function fetchWaterbody(org: string, id: string): Promise<Waterbody> {
  const key = `${org}/${id}`;
  let request = lookups.get(key);
  if (!request) {
    request = fetch(`/api/waterbody?${new URLSearchParams({ org, id })}`).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<Waterbody>;
    });
    request.catch(() => lookups.delete(key));
    lookups.set(key, request);
  }
  return request;
}
