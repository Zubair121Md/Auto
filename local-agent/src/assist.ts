/**
 * Assist apply for one application:
 * Apply → fill → Next… → pause at Submit (never auto-submit)
 */
import { api } from "./api/backendClient.js";
import { getAdapter } from "./adapters/index.js";
import { launchBrowser, openUrl } from "./browser/browserManager.js";
import { runApplyWizard } from "./form/wizardRunner.js";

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
    const task = await api.nextTask(workerId, "assist_apply");
    if (!task) {
      console.log("No queued assist tasks. From the app: Prepare → Assist apply, then re-run.");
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
  console.log("Flow: Apply → fill → Next… → you click Submit\n");

  await api.heartbeat(workerId, "busy", {
    task_id: taskId || null,
    ats: adapter.kind,
  });

  const { context, page, profilePath } = await launchBrowser({ headless: false });
  console.log(`Profile: ${profilePath}`);

  try {
    await openUrl(page, listingUrl);
    const wizard = await runApplyWizard(page, packet as never, adapter);

    console.log(`\nPaused at: ${wizard.paused_at} after ${wizard.steps} step(s)`);
    console.log("Filled:", wizard.filled);
    if (wizard.notes.length) console.log("Notes:", wizard.notes.slice(0, 20));

    if (taskId) {
      const ok = wizard.filled.length > 0 && wizard.paused_at !== "no_form";
      await api.updateTask(taskId, {
        status: ok ? "awaiting_approval" : "needs_user",
        result: {
          ats: adapter.kind,
          filled: wizard.filled,
          manualAnswers: wizard.manualAnswers,
          notes: wizard.notes,
          steps: wizard.steps,
          paused_at: wizard.paused_at,
          final_url: page.url(),
          open_form_url: page.url(),
          form_opened: wizard.form_opened,
          message: wizard.message,
        },
        error: ok ? undefined : wizard.paused_at,
      });
    }

    console.log(
      "\n*** YOUR TURN ***\nReview the form, click the highlighted Submit if ready.\nClose the browser when done."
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
