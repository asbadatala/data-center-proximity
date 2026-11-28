/**
 * The monthly data refresh: rebuilds the offline dataset from its live sources, checks the result, and writes
 * a summary of what changed. It never commits or opens a PR; .github/workflows/monthly-data-refresh.yml does
 * that, only when this exits 0 and reports `changed=true`.
 *
 *   1. Copies the committed data files to .cache/refresh/baseline.
 *   2. Runs the existing pipeline with --refresh-sources: the registry CSV, the DEQ table, ECHO and AQS
 *      are fetched again; permit PDFs, OCR text and geocodes are reused from .cache when already downloaded.
 *   3. Fails (exit 1) when the schema checks or the sanity bounds in scripts/lib/refresh.ts fail.
 *   4. If only fetch dates differ from the baseline, restores the baseline files: unchanged sources, no diff.
 *   5. Otherwise writes .cache/refresh/report.md, the PR description.
 *
 * Run with: npm run data:refresh
 * Options:
 *   --skip-sanity-gates   Skip the bounds against the committed data (a person checked the drop is real).
 *                         The schema checks always run.
 *   --skip-pipeline       Validate and diff the files as they are now, without fetching. For testing the gates.
 *   --baseline <dir>      Compare against this directory instead of snapshotting the working tree.
 *   --out <dir>           Where the report goes (default .cache/refresh).
 */
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadStatusOverrides, statusOverrideFlags } from "./lib/status-overrides";
import {
  REFRESH_FILES,
  diffSnapshots,
  hasChanges,
  renderFailure,
  renderNoChange,
  renderReport,
  sameExceptFetchDates,
  sanityProblems,
  schemaProblems,
  warnings,
  type Snapshot,
} from "./lib/refresh";

const root = process.cwd();
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const out = path.resolve(root, option("--out") ?? ".cache/refresh");
const baselineDir = path.resolve(root, option("--baseline") ?? path.join(out, "baseline"));

async function loadSnapshot(dir: string): Promise<Snapshot> {
  const read = async (file: string) => readFile(path.join(dir, file), "utf8");
  const json = async (file: string) => {
    try {
      return JSON.parse(await read(file));
    } catch (err) {
      throw new Error(`${file}: cannot be read as JSON (${String(err).slice(0, 100)})`);
    }
  };
  const detailFiles = await readdir(path.join(dir, REFRESH_FILES.siteDetails)).catch(() => []);
  const siteDetails: Snapshot["siteDetails"] = {};
  for (const f of detailFiles.filter((f) => f.endsWith(".json"))) {
    siteDetails[f.slice(0, -".json".length)] = await json(path.join(REFRESH_FILES.siteDetails, f));
  }
  return {
    dataCenters: await json(REFRESH_FILES.dataCenters),
    sitePins: await json(REFRESH_FILES.sitePins),
    siteDetails,
    manifest: await json(REFRESH_FILES.manifest),
    airPermits: await json(REFRESH_FILES.airPermits),
    airMonitors: await json(REFRESH_FILES.airMonitors),
    review: await read(REFRESH_FILES.review),
  };
}

/** Runs one existing pipeline script, echoing its log and keeping it for the report. */
function runScript(script: string, extra: string[]): Promise<{ code: number; output: string }> {
  return new Promise((resolve, reject) => {
    const tsx = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
    const child = spawn(process.execPath, [tsx, script, "--refresh-sources", ...extra], { cwd: root });
    let output = "";
    const take = (chunk: Buffer, to: NodeJS.WriteStream) => {
      output += chunk.toString();
      to.write(chunk);
    };
    child.stdout.on("data", (c) => take(c, process.stdout));
    child.stderr.on("data", (c) => take(c, process.stderr));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, output }));
  });
}

function summary(markdown: string) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown + "\n");
}

function setOutput(name: string, value: string) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

/** Set once the pipeline has overwritten the working tree, so a failure can put the committed files back. */
let regenerated = false;

async function fail(title: string, problems: string[]): Promise<never> {
  const report = renderFailure(title, problems);
  await mkdir(out, { recursive: true });
  if (regenerated) {
    // Keep what was rejected for inspection, then leave the tree as committed.
    for (const file of Object.values(REFRESH_FILES)) {
      await mkdir(path.dirname(path.join(out, "rejected", file)), { recursive: true });
      await cp(path.join(root, file), path.join(out, "rejected", file), { recursive: true }).catch(() => {});
    }
    await restoreBaseline();
  }
  await writeFile(path.join(out, "failure.md"), report);
  summary(report);
  console.error(`\n${report}`);
  setOutput("changed", "false");
  setOutput("failed", "true");
  process.exit(1);
}

async function restoreBaseline() {
  for (const file of Object.values(REFRESH_FILES)) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    // A directory is replaced whole, so a state file the rejected build added doesn't linger.
    await rm(path.join(root, file), { recursive: true, force: true });
    await cp(path.join(baselineDir, file), path.join(root, file), { recursive: true });
  }
}

async function main() {
  await mkdir(out, { recursive: true });
  for (const f of ["report.md", "failure.md", "pipeline.log"]) await rm(path.join(out, f), { force: true });

  if (!option("--baseline")) {
    await rm(baselineDir, { recursive: true, force: true });
    for (const file of Object.values(REFRESH_FILES)) {
      await mkdir(path.dirname(path.join(baselineDir, file)), { recursive: true });
      await cp(path.join(root, file), path.join(baselineDir, file), { recursive: true });
    }
  }
  const prev = await loadSnapshot(baselineDir);

  if (!flag("--skip-pipeline")) {
    regenerated = true;
    const registry = await runScript("scripts/build-data.ts", []);
    if (registry.code !== 0) return fail("the registry download or build", [tail(registry.output)]);
    const environment = await runScript("scripts/build-environment.ts", []);
    if (environment.code !== 0) return fail("the permit, compliance or monitor build", [tail(environment.output)]);
    await writeFile(path.join(out, "pipeline.log"), registry.output + "\n" + environment.output);
  }

  let next: Snapshot;
  try {
    next = await loadSnapshot(root);
  } catch (err) {
    return fail("a regenerated file is unreadable", [String(err)]);
  }

  const schema = schemaProblems(next);
  if (schema.length) return fail("schema checks", schema);

  const skip = flag("--skip-sanity-gates");
  const sanity = sanityProblems(prev, next);
  if (sanity.length && !skip) {
    return fail("sanity bounds against the committed data", [
      ...sanity,
      "These look like a broken download or parse, not a real change. Check the pipeline log, then rerun with skip_sanity_gates if the change is real.",
    ]);
  }
  const statusOverrides = await loadStatusOverrides(path.join(root, "data", "status-overrides.json"));
  const notes = [
    ...warnings(next),
    ...statusOverrideFlags(next.dataCenters, statusOverrides),
    ...(skip && sanity.length ? sanity.map((s) => `Sanity gate skipped on purpose: ${s}`) : []),
  ];

  if (sameExceptFetchDates(prev, next)) {
    await restoreBaseline();
    const report = renderNoChange(next);
    await writeFile(path.join(out, "report.md"), report);
    summary(report);
    console.log(`\n${report}`);
    setOutput("changed", "false");
    setOutput("failed", "false");
    return;
  }

  const diff = diffSnapshots(prev, next);
  const report = renderReport(prev, next, diff, notes);
  await writeFile(path.join(out, "report.md"), report);
  summary(report);
  console.log(`\n${report}`);
  console.log(hasChanges(diff) ? "Changes found." : "Changes found in the source data only (see the report).");
  setOutput("changed", "true");
  setOutput("failed", "false");
}

/** The end of a long log, where the error is. */
const tail = (text: string) => "Last lines of the log:\n\n```\n" + text.trim().split("\n").slice(-25).join("\n") + "\n```";

main().catch((err) => fail("unexpected error", [String(err?.stack ?? err)]));
