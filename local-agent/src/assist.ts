/**
 * Assist apply for one application:
 * 1) Load packet (profile + resume text already indexed server-side + saved Q&A)
 * 2) Open real listing in persistent browser
 * 3) Fill known fields
 * 4) For extra questions: RAG suggest → if unsure, ask you → save answer
 * 5) Pause — you review & submit (agent never auto-submits)
 */
import { api } from "./api/backendClient.js";
import { launchBrowser, openUrl } from "./browser/browserManager.js";
import { fillKnownFields, handleOpenQuestions } from "./form/formFiller.js";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

async function main() {
  const applicationId = process.argv.find((a) =>
    /^[0-9a-f-]{36}$/i.test(a)
  );
  const workerId = process.env.WORKER_ID || "local-mac";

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

  console.log(`\nJob: ${packet.job?.title} @ ${packet.job?.company}`);
  console.log(`URL: ${url}`);
  console.log("Opening browser (you handle login / CAPTCHA / MFA)…\n");

  const { context, page, profilePath } = await launchBrowser();
  console.log(`Profile: ${profilePath}`);

  try {
    await openUrl(page, url);
    const filled = await fillKnownFields(page, packet);
    console.log("Filled fields:", filled.length ? filled : "(none matched yet — page may need Apply click)");

    const rl = readline.createInterface({ input, output });
    await rl.question(
      "\nNavigate to the application form if needed, then press Enter to run RAG fill on textareas… "
    );
    rl.close();

    const report = await handleOpenQuestions(page, packet);
    console.log("\nFill report:", JSON.stringify(report, null, 2));

    if (taskId) {
      await api.updateTask(taskId, {
        status: "awaiting_approval",
        result: {
          filled: report.filled,
          manualAnswers: report.manualAnswers,
          message: "Paused for your review — submit only if you approve in the browser.",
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
  }
}

main();
