/**
 * Parallel local worker:
 * - verify loop: HTTP-first posting checks (browser only if VERIFY_USE_BROWSER=true)
 * - assist loop: ONLY when you queue Assist (visible Chrome) — never auto from crawl
 * - /assist wake on :8787 opens Chrome immediately (no poll wait)
 */
import { api, type AgentTask, type ApplyPacket } from "./api/backendClient.js";
import { directPacket, refreshPacketCache, saveCachedPacket, type DirectJob } from "./packetCache.js";
import { getAdapter } from "./adapters/index.js";
import { registerAssistWake } from "./assistWake.js";
import {
  focusAssistBrowser,
  launchBrowser,
  launchVerifyBrowser,
  normalizeJobUrl,
  openUrl,
} from "./browser/browserManager.js";
import { withAssistLock } from "./assistLock.js";
import { runApplyWizard } from "./form/wizardRunner.js";
import { verifyPostingActive, verifyPostingHttp } from "./verify/verifyPosting.js";

const workerId = process.env.WORKER_ID || "local-mac";
/** Assist polls fast; verify can be slower. */
/** Idle poll default 5s — 1s polling burned Supabase egress for empty claims. */
const pollMs = Math.max(2000, Number(process.env.WORKER_POLL_MS || 5000));
const VERIFY_PARALLEL = Math.max(1, Number(process.env.VERIFY_PARALLEL || 2));
const VERIFY_USE_BROWSER = process.env.VERIFY_USE_BROWSER === "true";
const ASSIST_ENABLED = process.env.ASSIST_ENABLED !== "false";

let assistBusy = false;
let assistKick: (() => void) | null = null;

function waitAssistIdle(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    if (assistKick) {
      const prev = assistKick;
      assistKick = () => {
        prev();
        resolve();
      };
    } else {
      assistKick = () => resolve();
    }
    setTimeout(resolve, ms);
  }).then(() => {
    assistKick = null;
  });
}

function kickAssistLoop() {
  assistKick?.();
  assistKick = null;
}

async function processVerify(task: AgentTask) {
  const url = task.payload_json?.canonical_url || task.payload_json?.job?.canonical_url;
  if (!url) {
    await api.updateTask(task.id, { status: "failed", error: "missing url" });
    return;
  }
  console.log(`\n[verify] ${task.payload_json.job_title || "job"} → ${url}`);
  await api.updateTask(task.id, { status: "running" });

  try {
    const http = await verifyPostingHttp(url);
    if (http) {
      console.log(`[verify] http active=${http.active} reason=${http.reason}`);
      await api.verifyResult(task.id, http);
      return;
    }

    if (!VERIFY_USE_BROWSER) {
      console.log("[verify] inconclusive HTTP; skipping browser (VERIFY_USE_BROWSER=false)");
      await api.verifyResult(task.id, {
        active: true,
        reason: "http_inconclusive_no_browser",
        status_code: null,
        title: null,
        final_url: url,
        method: "http_soft",
      });
      return;
    }

    const { context, page, browser } = await launchVerifyBrowser();
    try {
      const result = await verifyPostingActive(page, url);
      console.log(`[verify] playwright active=${result.active} reason=${result.reason}`);
      await api.verifyResult(task.id, result);
    } finally {
      await context.close().catch(() => undefined);
      await browser?.close().catch(() => undefined);
    }
  } catch (err) {
    console.error(err);
    await api.updateTask(task.id, { status: "failed", error: String(err) });
  }
}

/** Backend status calls never block the browser — Render can take minutes when cold. */
function report(taskId: string | undefined, body: Parameters<typeof api.updateTask>[1]) {
  if (taskId) void api.updateTask(taskId, body).catch((err) => console.warn("[assist] status update failed", String(err).slice(0, 120)));
}

async function runAssist(packet: ApplyPacket, taskId?: string) {
  await withAssistLock(async () => {
    assistBusy = true;
    let context: Awaited<ReturnType<typeof launchBrowser>>["context"] | undefined;
    let browser: Awaited<ReturnType<typeof launchBrowser>>["browser"];
    const t0 = Date.now();
    const since = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
    try {
      const p = packet as ApplyPacket & { canonical_url?: string; open_form_url?: string; job_title?: string; company_name?: string };
      const rawUrl = p.job?.canonical_url || p.canonical_url || p.open_form_url || "";
      const url = normalizeJobUrl(rawUrl);
      if (!url) {
        report(taskId, { status: "failed", error: `missing/invalid url: ${rawUrl || "(empty)"}` });
        return;
      }
      console.log(`\n[assist] ${p.job?.title || p.job_title} @ ${p.job?.company || p.company_name}${taskId ? "" : " (direct)"}`);
      console.log(`[assist] URL: ${url}`);
      report(taskId, { status: "running" });
      void api.heartbeat(workerId, "busy", { task_id: taskId, task_type: "assist_apply" }).catch(() => undefined);

      const adapter = getAdapter(url);
      const launched = await launchBrowser({ headless: false });
      context = launched.context;
      browser = launched.browser;
      const { page } = launched;
      focusAssistBrowser();
      console.log(`[assist] Chrome up ${since()}`);

      await openUrl(page, url);
      console.log(`[assist] page loaded ${since()}`);
      const wizard = await runApplyWizard(page, packet, adapter);
      focusAssistBrowser();

      console.log(`[assist] filled ${wizard.filled.length} fields in ${since()} · paused_at=${wizard.paused_at}`);
      if (wizard.notes.length) console.log("Notes:", wizard.notes.slice(0, 20));

      const endPage = wizard.activePage && !wizard.activePage.isClosed() ? wizard.activePage : page;
      const finalUrl = normalizeJobUrl(!endPage.isClosed() ? endPage.url() : "") || url;
      const ok = wizard.filled.length > 0 && wizard.paused_at === "submit" && wizard.form_opened;

      report(taskId, {
        status: ok ? "awaiting_approval" : "needs_user",
        result: {
          ats: adapter.kind,
          filled: wizard.filled,
          manualAnswers: wizard.manualAnswers,
          notes: wizard.notes,
          steps: wizard.steps,
          paused_at: wizard.paused_at,
          final_url: finalUrl,
          open_form_url: finalUrl,
          form_opened: wizard.form_opened,
          message: wizard.message,
        },
        error: ok ? undefined : wizard.paused_at === "no_form" ? "apply_form_not_opened" : "needs_manual_fields",
      });
      console.log(
        ok
          ? "*** YOUR TURN — Submit in Chrome, then tick ✓ Applied once in Jobs ***"
          : "*** NEEDS YOU — finish fields in Chrome, Submit, tick ✓ Applied once ***"
      );

      // Free the lock now; mark done when the window closes (or after 45 min).
      const ctx = context;
      const br = browser;
      void new Promise<void>((resolve) => {
        ctx?.on("close", () => resolve());
        br?.on("disconnected", () => resolve());
        setTimeout(resolve, 45 * 60_000);
      }).then(() => report(taskId, { status: "done" }));
    } catch (err) {
      console.error("[assist] error (continuing):", err);
      report(taskId, { status: "failed", error: String(err) });
      await context?.close().catch(() => undefined);
      await browser?.close().catch(() => undefined);
    } finally {
      assistBusy = false;
      void api.heartbeat(workerId, "online", {}).catch(() => undefined);
      kickAssistLoop();
    }
  });
}

async function processAssist(task: AgentTask) {
  void saveCachedPacket(task.payload_json).catch(() => undefined);
  await runAssist(task.payload_json, task.id);
}

async function startDirectAssist(job: DirectJob): Promise<boolean> {
  if (!ASSIST_ENABLED) return false;
  const packet = await directPacket(job);
  if (!packet) {
    console.warn("[assist] no cached profile yet — falling back to backend task");
    return false;
  }
  void runAssist(packet);
  return true;
}

async function claimAssistNow(): Promise<boolean> {
  if (assistBusy || !ASSIST_ENABLED) return false;
  const task = await api.nextTask(`${workerId}-a`, "assist_apply");
  if (!task) return false;
  // Fire without awaiting so wake HTTP returns instantly
  void processAssist(task);
  return true;
}

async function verifyLoop() {
  const inFlight = new Set<Promise<void>>();
  for (;;) {
    try {
      if (assistBusy) {
        await new Promise((r) => setTimeout(r, pollMs));
        continue;
      }
      while (inFlight.size < VERIFY_PARALLEL && !assistBusy) {
        const task = await api.nextTask(`${workerId}-v`, "verify_posting");
        if (!task) break;
        const p = processVerify(task).finally(() => inFlight.delete(p));
        inFlight.add(p);
      }
      if (inFlight.size === 0) {
        await new Promise((r) => setTimeout(r, Math.max(pollMs, 3000)));
      } else {
        await Promise.race(inFlight);
      }
    } catch (err) {
      console.error("verifyLoop error", err);
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }
}

async function assistLoop() {
  if (!ASSIST_ENABLED) {
    console.log("Assist loop disabled (ASSIST_ENABLED=false) — no Chrome windows.");
    for (;;) await new Promise((r) => setTimeout(r, 60_000));
  }
  registerAssistWake(async (job) => {
    console.log(`[assist] wake received${job ? ` — direct ${job.canonical_url}` : " — claiming now"}`);
    if (job && (await startDirectAssist(job))) return true;
    kickAssistLoop();
    void claimAssistNow();
    return false;
  });

  for (;;) {
    try {
      if (!assistBusy) {
        const got = await claimAssistNow();
        if (got) {
          await waitAssistIdle(200);
          continue;
        }
      }
      await waitAssistIdle(pollMs);
    } catch (err) {
      console.error("assistLoop error", err);
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }
}

async function main() {
  console.log("ApplyPilot local worker");
  console.log(`API: ${process.env.BACKEND_API_URL || "http://127.0.0.1:8000"}`);
  console.log(
    `Worker=${workerId} · verify parallel=${VERIFY_PARALLEL} · verify_browser=${VERIFY_USE_BROWSER} · assist=${ASSIST_ENABLED} · poll=${pollMs}ms`
  );
  console.log(
    "Chrome opens ONLY when you queue Assist (instant wake via :8787/assist). Verify stays HTTP-only."
  );
  const { startFmServer } = await import("./fmServer.js");
  startFmServer();
  void api
    .registerWorker(workerId, process.platform)
    .then(() => console.log("Registered.\n"))
    .catch((err) => console.warn("register failed (will keep running)", String(err).slice(0, 120)));

  const refreshCache = () =>
    refreshPacketCache().then((ok) => console.log(ok ? "[cache] profile packet refreshed" : "[cache] refresh skipped"));
  void refreshCache();
  setInterval(refreshCache, 30 * 60_000);

  setInterval(() => {
    api.heartbeat(workerId, "online").catch((err) => console.warn("heartbeat failed", err));
  }, 45_000);

  await Promise.all([verifyLoop(), assistLoop()]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});