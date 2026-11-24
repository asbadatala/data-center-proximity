import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path, { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Whether the OCR tools (poppler's pdftoppm and tesseract) are installed. */
export async function ocrAvailable(): Promise<boolean> {
  try {
    await Promise.all([run("pdftoppm", ["-v"]), run("tesseract", ["--version"])]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Text of a scanned PDF by OCR, one row-major line per printed line. A permit's equipment
 * table sits in the first pages, so later pages are skipped.
 */
export async function ocrPdf(bytes: Uint8Array, maxPages = 9): Promise<string> {
  // OCR takes seconds a page, and different tesseract versions read a scan differently. The text is kept in
  // the repo, keyed by the PDF's hash, so a scan is read once and a refresh on another machine reuses it.
  // --refresh redoes it.
  const cacheFile = path.join(
    process.cwd(),
    "data",
    "ocr",
    `${createHash("sha1").update(bytes).digest("hex")}-${maxPages}.txt`,
  );
  const cached = process.argv.includes("--refresh") ? null : await readFile(cacheFile, "utf8").catch(() => null);
  if (cached !== null) return cached;
  const dir = await mkdtemp(join(tmpdir(), "ocr-"));
  try {
    await writeFile(join(dir, "in.pdf"), bytes);
    await run("pdftoppm", ["-r", "200", "-gray", "-l", String(maxPages), "-png", join(dir, "in.pdf"), join(dir, "p")]);
    const pages = (await readdir(dir)).filter((f) => f.endsWith(".png")).sort();
    const texts: string[] = [];
    for (const page of pages) {
      const { stdout } = await run("tesseract", [join(dir, page), "-", "--psm", "6"], {
        env: { ...process.env, OMP_THREAD_LIMIT: "1" },
        maxBuffer: 16 * 1024 * 1024,
      });
      texts.push(stdout);
    }
    const text = texts.join("\n");
    await mkdir(path.dirname(cacheFile), { recursive: true });
    await writeFile(cacheFile, text);
    return text;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
