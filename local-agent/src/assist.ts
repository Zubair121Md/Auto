/**
 * Assist apply for one application:
 * 1) Load packet / create task
 * 2) Detect ATS → open apply form
 * 3) Field detector/mapper fill + RAG questions
 * 4) Pause — you review & submit (never auto-submit)
 */
import { api } from "./api/backendClient.js";
import { getAdapter } from "./adapters/index.js";
import { launchBrowser, openUrl } from "./browser/browserManager.js";
import { handleOpenQuestions } from "./form/formFiller.js";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

async function main() {
  const applicationId = process.argv.find((a) => /^[0-9a-f-]{36}$/i.test(a));
  const workerId = process.env.WORKER_ID || "local-mac";

  await api.registerWorker(workerId, process.platform).catch(() => undefined);

  let packet;
  let taskId: string | undefined;

  if (applicationId) {
    console.log(`Loading packet for application ${applicationId}…`);
    const task = await api.createTask(applicationId);
    taskId = task.id;
    packet = task.payload_json;
    await api.updateTask(taskId, { status: "running" });
  } else {
    console.log("No application id — claiming next queued task…");
    const task = await api.nextTask(workerId);
    if (!task) {
      console.log("No queued assist tasks. From the app: Prepare → Assist apply, then re-run.");
      process.exit(0);
    }
    if (task.task_type === "verify_posting") {
      console.log("Next task is verify_posting — run: npm run worker");
      process.exit(0);
    }
    taskId = task.id;
    packet = task.payload_json;
    await api.updateTask(taskId, { status: "running" });
  }

  const url = packet.job?.canonical_url;
  if (!url) {
    console.error("No job URL in packet.");
    if (taskId) await api.updateTask(taskId, { status: "failed", error: "missing url" });
    process.exit(1);
  }
  const listingUrl: string = url;

  const adapter = getAdapter(listingUrl);
  console.log(`\nJob: ${packet.job?.title} @ ${packet.job?.company}`);
  console.log(`URL: ${listingUrl}`);
  console.log(`ATS: ${adapter.kind}`);
  console.log("Opening browser (you handle login / CAPTCHA / MFA)…\n");

  await api.heartbeat(workerId, "busy", {
    task_id: taskId || null,
    ats: adapter.kind,
  });

  const { context, page, profilePath } = await launchBrowser();
  console.log(`Profile: ${profilePath}`);

  try {
    await openUrl(page, listingUrl);
    if (adapter.openApplyForm) {
      await adapter.openApplyForm(page);
    }
    const filled = await adapter.fill(page, packet as never);
    console.log("Filled fields:", filled.filled.length ? filled.filled : "(none yet)");
    if (filled.notes.length) console.log("Notes:", filled.notes);

    const rl = readline.createInterface({ input, output });
    await rl.question(
      "\nNavigate to the application form if needed, then press Enter to run RAG fill on textareas… "
    );
    rl.close();

    const report = await handleOpenQuestions(page, packet as never);
    console.log("\nFill report:", JSON.stringify(report, null, 2));

    if (taskId) {
      await api.updateTask(taskId, {
        status: "awaiting_approval",
        result: {
          ats: adapter.kind,
          filled: [...filled.filled, ...report.filled],
          manualAnswers: report.manualAnswers,
          notes: filled.notes,
          final_url: page.url(),
          open_form_url: page.url(),
          message: "Paused before submit — open this form URL to finish.",
        },
      });
    }

    console.log(
      "\n*** STOPPED BEFORE SUBMIT ***\nReview the form, then submit yourself if it looks right.\nClose the browser when done."
    );

    await new Promise<void>((resolve) => context.on("close", () => resolve()));
    if (taskId) await api.updateTask(taskId, { status: "done" });
  } catch (err) {
    console.error(err);
    if (taskId) {
      await api.updateTask(taskId, {
        status: "failed",
        error: String(err),
      });
    }
    process.exitCode = 1;
  } finally {
    try {
      await context.close();
    } catch {
      /* closed */
    }
    await api.heartbeat(workerId, "online", {}).catch(() => undefined);
  }
}

main();
