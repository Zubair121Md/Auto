/**
 * Parallel local worker:
 * - verify loop: up to VERIFY_PARALLEL posting checks at once (HTTP-first)
 * - assist loop: Apply → fill → Next… → pause at Submit (never auto-submit)
 */
import { api, type AgentTask } from "./api/backendClient.js";
import { getAdapter } from "./adapters/index.js";
import {
  launchBrowser,
  launchVerifyBrowser,
  normalizeJobUrl,
  openUrl,
} from "./browser/browserManager.js";
import { withAssistLock } from "./assistLock.js";
import { runApplyWizard } from "./form/wizardRunner.js";
import { verifyPostingActive, verifyPostingHttp } from "./verify/verifyPosting.js";

const workerId = process.env.WORKER_ID || "local-mac";
const pollMs = Number(process.env.WORKER_POLL_MS || 2500);
const VERIFY_PARALLEL = Math.max(1, Number(process.env.VERIFY_PARALLEL || 4));
/** While assist has the browser open, pause verify to avoid Chrome contention. */
let assistBusy = false;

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

async function processAssist(task: AgentTask) {
  await withAssistLock(async () => {
    assistBusy = true;
    const packet = task.payload_json;
    const rawUrl =
      packet.job?.canonical_url ||
      packet.canonical_url ||
      (packet as { open_form_url?: string }).open_form_url ||
      "";
    const url = normalizeJobUrl(rawUrl);
    if (!url) {
      await api.updateTask(task.id, {
        status: "failed",
        error: `missing/invalid url: ${rawUrl || "(empty)"}`,
      });
      assistBusy = false;
      return;
    }
    console.log(
      `\n[assist] ${packet.job?.title || packet.job_title} @ ${packet.job?.company || packet.company_name}`
    );
    console.log(`[assist] URL: ${url}`);
    await api.updateTask(task.id, { status: "running" });
    await api.heartbeat(workerId, "busy", { task_id: task.id, task_type: "assist_apply" });

    const adapter = getAdapter(url);
    console.log(`ATS adapter: ${adapter.kind}`);

    const launched = await launchBrowser({ headless: false });
    const { context, page, browser } = launched;
    try {
      await openUrl(page, url);
      const wizard = await runApplyWizard(page, packet as never, adapter);

      console.log(`[wizard] paused_at=${wizard.paused_at} steps=${wizard.steps}`);
      console.log("Filled:", wizard.filled);
      if (wizard.notes.length) console.log("Notes:", wizard.notes.slice(0, 20));

      const endPage = wizard.activePage && !wizard.activePage.isClosed() ? wizard.activePage : page;
      const finalUrl =
        normalizeJobUrl(!endPage.isClosed() ? endPage.url() : "") || url;

      const ok =
        wizard.filled.length > 0 &&
        wizard.paused_at === "submit" &&
        wizard.form_opened;

      await api.updateTask(task.id, {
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
        error: ok
          ? undefined
          : wizard.paused_at === "no_form"
            ? "apply_form_not_opened"
            : "needs_manual_fields",
      });
      console.log(
        ok
          ? "*** YOUR TURN — click Submit, then close the browser ***"
          : "*** NEEDS YOU — browser left open (close when done) ***"
      );

      await new Promise<void>((resolve) => {
        const done = () => resolve();
        context.on("close", done);
        browser?.on("disconnected", done);
      });
      await api.updateTask(task.id, { status: "done" });
    } catch (err) {
      console.error(err);
      await api.updateTask(task.id, { status: "failed", error: String(err) });
      await context.close().catch(() => undefined);
      await browser?.close().catch(() => undefined);
    } finally {
      assistBusy = false;
      await api.heartbeat(workerId, "online", {});
    }
  });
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
        await new Promise((r) => setTimeout(r, pollMs));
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
  for (;;) {
    try {
      const task = await api.nextTask(`${workerId}-a`, "assist_apply");
      if (task) await processAssist(task);
      else await new Promise((r) => setTimeout(r, pollMs));
    } catch (err) {
      console.error("assistLoop error", err);
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }
}

async function main() {
  console.log("ApplyPilot local worker (parallel)");
  console.log(`API: ${process.env.BACKEND_API_URL || "http://127.0.0.1:8000"}`);
  console.log(`Worker id: ${workerId} · verify parallel=${VERIFY_PARALLEL}`);
  console.log("Assist: Apply → fill → Next… → pause at Submit (never auto-submits)");
  await api.registerWorker(workerId, process.platform);
  console.log("Registered. Verify + assist loops running together.\n");

  setInterval(() => {
    api.heartbeat(workerId, "online").catch((err) => console.warn("heartbeat failed", err));
  }, 45_000);

  await Promise.all([verifyLoop(), assistLoop()]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
