/**
 * Long-running local worker:
 * - registers + heartbeats with the API
 * - claims next task (assist_apply or verify_posting)
 * - opens Playwright for verify / assist
 *
 * Usage: npm run worker
 */
import { api, type AgentTask } from "./api/backendClient.js";
import { getAdapter } from "./adapters/index.js";
import { launchBrowser, openUrl } from "./browser/browserManager.js";
import { handleOpenQuestions } from "./form/formFiller.js";
import { verifyPostingActive } from "./verify/verifyPosting.js";

const workerId = process.env.WORKER_ID || "local-mac";
const pollMs = Number(process.env.WORKER_POLL_MS || 8000);

async function processVerify(task: AgentTask) {
  const url = task.payload_json?.canonical_url || task.payload_json?.job?.canonical_url;
  if (!url) {
    await api.updateTask(task.id, { status: "failed", error: "missing url" });
    return;
  }
  console.log(`\n[verify] ${task.payload_json.job_title || "job"} → ${url}`);
  await api.updateTask(task.id, { status: "running" });
  await api.heartbeat(workerId, "busy", { task_id: task.id, task_type: "verify_posting" });

  const { context, page } = await launchBrowser();
  try {
    const result = await verifyPostingActive(page, url);
    console.log(`[verify] active=${result.active} reason=${result.reason}`);
    await api.verifyResult(task.id, result);
  } catch (err) {
    console.error(err);
    await api.updateTask(task.id, { status: "failed", error: String(err) });
  } finally {
    await context.close().catch(() => undefined);
    await api.heartbeat(workerId, "online", {});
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

  const { context, page } = await launchBrowser();
  try {
    await openUrl(page, url);
    if (adapter.openApplyForm) await adapter.openApplyForm(page);
    const fill = await adapter.fill(page, packet as never);
    console.log("Filled:", fill.filled);
    if (fill.notes.length) console.log("Notes:", fill.notes);

    const report = await handleOpenQuestions(page, packet as never);
    await api.updateTask(task.id, {
      status: "awaiting_approval",
      result: {
        ats: adapter.kind,
        filled: [...fill.filled, ...report.filled],
        manualAnswers: report.manualAnswers,
        notes: fill.notes,
        final_url: page.url(),
        open_form_url: page.url(),
        message: "Paused before submit — open form URL in Applications to finish.",
      },
    });
    console.log("*** STOPPED BEFORE SUBMIT — close the browser when done ***");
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

async function tick() {
  const task = await api.nextTask(workerId);
  if (!task) return false;
  const type = task.task_type || "assist_apply";
  if (type === "verify_posting") await processVerify(task);
  else await processAssist(task);
  return true;
}

async function main() {
  console.log("ApplyPilot local worker");
  console.log(`API: ${process.env.BACKEND_API_URL || "http://127.0.0.1:8000"}`);
  console.log(`Worker id: ${workerId}`);
  await api.registerWorker(workerId, process.platform);
  console.log("Registered. Polling for assist_apply / verify_posting tasks…");
  console.log("(Queue verify from API: POST /api/v1/agent/tasks/verify-batch)\n");

  // Heartbeat timer
  setInterval(() => {
    api.heartbeat(workerId, "online").catch((err) => console.warn("heartbeat failed", err));
  }, 30_000);

  for (;;) {
    try {
      const worked = await tick();
      if (!worked) await new Promise((r) => setTimeout(r, pollMs));
    } catch (err) {
      console.error("tick error", err);
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
