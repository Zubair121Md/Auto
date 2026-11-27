/**
 * Parallel local worker:
 * - verify loop: up to VERIFY_PARALLEL posting checks at once (HTTP-first)
 * - assist loop: one form-fill at a time (stops before submit)
 * Both run simultaneously.
 */
import { api, type AgentTask } from "./api/backendClient.js";
import { getAdapter } from "./adapters/index.js";
import { pageLooksLikeApplyForm } from "./adapters/applyForm.js";
import { launchBrowser, launchVerifyBrowser, openUrl } from "./browser/browserManager.js";
import { handleOpenQuestions } from "./form/formFiller.js";
import { verifyPostingActive, verifyPostingHttp } from "./verify/verifyPosting.js";

const workerId = process.env.WORKER_ID || "local-mac";
const pollMs = Number(process.env.WORKER_POLL_MS || 2500);
const VERIFY_PARALLEL = Math.max(1, Number(process.env.VERIFY_PARALLEL || 4));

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
  const packet = task.payload_json;
  const url = packet.job?.canonical_url;
  if (!url) {
    await api.updateTask(task.id, { status: "failed", error: "missing url" });
    return;
  }
  console.log(`\n[assist] ${packet.job?.title} @ ${packet.job?.company}`);
  await api.updateTask(task.id, { status: "running" });
  await api.heartbeat(workerId, "busy", { task_id: task.id, task_type: "assist_apply" });

  const adapter = getAdapter(url);
  console.log(`ATS adapter: ${adapter.kind}`);

  // Always headed for assist — HEADLESS=true must not hide the apply form.
  const { context, page } = await launchBrowser({ headless: false });
  try {
    await openUrl(page, url);
    if (adapter.openApplyForm) await adapter.openApplyForm(page);

    const onForm = await pageLooksLikeApplyForm(page);
    console.log(`On apply form: ${onForm} · url=${page.url()}`);

    const fill = onForm
      ? await adapter.fill(page, packet as never)
      : { ats: adapter.kind, filled: [] as string[], notes: ["Still on job description — Apply form not opened"] };

    console.log("Filled:", fill.filled);
    if (fill.notes.length) console.log("Notes:", fill.notes);

    const report = onForm
      ? await handleOpenQuestions(page, packet as never)
      : { filled: [] as string[], manualAnswers: [] as string[] };

    const allFilled = [...fill.filled, ...report.filled];
    const finalUrl = page.url();

    if (allFilled.length === 0) {
      await api.updateTask(task.id, {
        status: "needs_user",
        result: {
          ats: adapter.kind,
          filled: [],
          notes: fill.notes,
          final_url: finalUrl,
          open_form_url: finalUrl,
          form_opened: onForm,
          message:
            "Not filled — still on the job page or no inputs found. Click Apply yourself in the open browser (or Open listing), then re-queue assist from Applications.",
        },
        error: "no_fields_filled",
      });
      console.log("*** NO FIELDS FILLED — browser left open for you ***");
    } else {
      await api.updateTask(task.id, {
        status: "awaiting_approval",
        result: {
          ats: adapter.kind,
          filled: allFilled,
          manualAnswers: report.manualAnswers,
          notes: fill.notes,
          final_url: finalUrl,
          open_form_url: finalUrl,
          form_opened: true,
          message: "Paused before submit — open form URL in Applications to finish.",
        },
      });
      console.log("*** STOPPED BEFORE SUBMIT — close the browser when done ***");
    }

    await new Promise<void>((resolve) => context.on("close", () => resolve()));
    await api.updateTask(task.id, { status: "done" });
  } catch (err) {
    console.error(err);
    await api.updateTask(task.id, { status: "failed", error: String(err) });
    await context.close().catch(() => undefined);
  } finally {
    await api.heartbeat(workerId, "online", {});
  }
}

async function verifyLoop() {
  const inFlight = new Set<Promise<void>>();
  for (;;) {
    try {
      while (inFlight.size < VERIFY_PARALLEL) {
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
  console.log("Assist opens a visible browser (headed) even if HEADLESS=true in .env");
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
