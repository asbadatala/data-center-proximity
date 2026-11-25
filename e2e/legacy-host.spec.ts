import http from "node:http";
import { expect, test } from "@playwright/test";

const PORT = 3100;

function probe(host: string, path: string) {
  return new Promise<{ status: number; location?: string }>((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port: PORT, path, method: "GET", headers: { host } }, (res) => {
      res.resume();
      const location = res.headers.location;
      resolve({ status: res.statusCode ?? 0, location: Array.isArray(location) ? location[0] : location });
    });
    req.on("error", reject);
    req.end();
  });
}

test("the old production host 308s to howclose; preview and local hosts do not", async () => {
  // An empty :path* drops the slash, so / lands on the origin with no trailing slash.
  expect(await probe("data-center-proximity.vercel.app", "/")).toEqual({
    status: 308,
    location: "https://howclose.vercel.app",
  });
  expect(await probe("data-center-proximity.vercel.app", "/methodology?q=1")).toEqual({
    status: 308,
    location: "https://howclose.vercel.app/methodology?q=1",
  });

  for (const host of ["localhost:3100", "127.0.0.1:3100", "howclose.vercel.app", "dcp-git-rename-team.vercel.app"]) {
    const res = await probe(host, "/methodology");
    expect(res.status, host).toBe(200);
    expect(res.location, host).toBeUndefined();
  }
});
