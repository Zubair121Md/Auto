/**
 * Headless timing check for the assist fill path.
 * Usage: npx tsx scripts/time-fill.ts [url]
 */
import { chromium } from "playwright";
import type { ApplyPacket } from "../src/api/backendClient.js";
import { getAdapter } from "../src/adapters/index.js";
import { runApplyWizard } from "../src/form/wizardRunner.js";
import { missingRequired } from "../src/form/requiredCheck.js";
import { loadCachedPacket, saveCachedPacket } from "../src/packetCache.js";

const BASE = (process.env.BACKEND_API_URL || "https://auto-6myx.onrender.com").replace(/\/$/, "");
const url =
  process.argv[2] ||
  "https://job-boards.greenhouse.io/embed/job_app?for=squarepointcapital&token=2546549";

async function loadPacket(): Promise<ApplyPacket> {
  const cached = await loadCachedPacket();
  if (cached) return cached;
  const res = await fetch(`${BASE}/api/v1/agent/tasks`);
  const tasks = (await res.json()) as { task_type: string; payload_json: ApplyPacket }[];
  const t = tasks.find((x) => x.task_type === "assist_apply" && x.payload_json?.candidate);
  if (!t) throw new Error("no assist task payload to borrow candidate data from");
  await saveCachedPacket(t.payload_json);
  return t.payload_json;
}

const t0 = Date.now();
const mark = (label: string) => console.log(`[time] ${label}: ${((Date.now() - t0) / 1000).toFixed(1)}s`);

const packet = await loadPacket();
mark("packet");
const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext()).newPage();
mark("browser");
await page.goto(url, { waitUntil: "domcontentloaded" });
mark("navigate");
const wizard = await runApplyWizard(page, packet, getAdapter(url));
mark("wizard");
// Let the S3 resume upload finish, then confirm nothing was reset.
await page.waitForTimeout(3_000);
const missing = await missingRequired(wizard.activePage || page);
const resumeShown = await page.evaluate(`document.body.innerText.includes("ZubairMdIshaq")`);
console.log("resume shown on form:", resumeShown);
mark("done");
console.log("filled:", wizard.filled.length, wizard.filled);
console.log("notes:", wizard.notes);
console.log("missing required:", missing);
await browser.close();
