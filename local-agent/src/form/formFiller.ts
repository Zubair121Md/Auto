import type { Page } from "playwright";
import type { ApplyPacket } from "../api/backendClient.js";
import { api } from "../api/backendClient.js";
import { detectFields } from "./fieldDetector.js";
import { mapFieldsToValues } from "./fieldMapper.js";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

type FillReport = {
  filled: string[];
  skipped: string[];
  manualAnswers: { question: string; answer: string }[];
};

function cssEscape(value: string): string {
  return value.replace(/([ !"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, "\\$1");
}

async function fillIfEmpty(page: Page, selector: string, value: string): Promise<boolean> {
  if (!value) return false;
  const loc = page.locator(selector).first();
  if ((await loc.count()) === 0) return false;
  try {
    const current = await loc.inputValue().catch(() => "");
    if (current && current.trim()) return false;
    await loc.fill(value);
    return true;
  } catch {
    return false;
  }
}

/** Fill common profile fields via detector/mapper (+ legacy selectors). */
export async function fillKnownFields(page: Page, packet: ApplyPacket): Promise<string[]> {
  const filled: string[] = [];
  const fields = await detectFields(page);
  const mapped = mapFieldsToValues(fields, packet);

  for (const item of mapped) {
    const f = item.field;
    try {
      let locator;
      if (f.id) locator = page.locator(`#${cssEscape(f.id)}`);
      else if (f.name) locator = page.locator(`[name="${f.name.replace(/"/g, '\\"')}"]`).first();
      else locator = page.locator(`${f.tag}:visible`).nth(f.index);
      const current = await locator.inputValue().catch(() => "");
      if (current?.trim()) continue;
      await locator.fill(item.value);
      filled.push(item.key);
    } catch {
      /* try legacy below */
    }
  }

  const c = packet.candidate;
  const attempts: [string, string][] = [
    ['input[name*="name" i], input[autocomplete="name"], input[id*="name" i]', c.full_name],
    ['input[type="email"], input[name*="email" i], input[autocomplete="email"]', c.email],
    ['input[type="tel"], input[name*="phone" i], input[autocomplete="tel"]', c.phone || ""],
    ['input[name*="city" i], input[name*="location" i]', c.city || ""],
    ['input[name*="linkedin" i]', c.linkedin_url || ""],
    ['input[name*="github" i]', c.github_url || ""],
  ];

  for (const [sel, value] of attempts) {
    if (await fillIfEmpty(page, sel, value)) filled.push(sel);
  }
  return [...new Set(filled)];
}

async function askHuman(question: string, suggestion: string): Promise<string> {
  const rl = readline.createInterface({ input, output });
  console.log("\n--- Manual question ---");
  console.log(question);
  if (suggestion) {
    console.log(`\nSuggested (from profile/docs/memory):\n${suggestion}\n`);
  }
  const answer = await rl.question(
    suggestion
      ? "Press Enter to accept suggestion, or type your answer: "
      : "Type your answer (saved for future apps): "
  );
  rl.close();
  const trimmed = answer.trim();
  return trimmed || suggestion;
}

export type OpenQuestionOpts = {
  /** When false (LaunchAgent worker), never block on stdin — use RAG/memory only. */
  interactive?: boolean;
};

/**
 * Detect unlabeled textareas / long text inputs and use RAG + manual save.
 */
export async function handleOpenQuestions(
  page: Page,
  packet: ApplyPacket,
  opts: OpenQuestionOpts = {}
): Promise<FillReport> {
  const interactive = opts.interactive !== false && Boolean(process.stdin.isTTY);
  const report: FillReport = { filled: [], skipped: [], manualAnswers: [] };
  if (page.isClosed()) return report;
  const textareas = page.locator("textarea:visible");
  const count = await textareas.count().catch(() => 0);

  for (let i = 0; i < Math.min(count, 8); i++) {
    const area = textareas.nth(i);
    const name = (await area.getAttribute("name")) || "";
    const id = (await area.getAttribute("id")) || "";
    const placeholder = (await area.getAttribute("placeholder")) || "";
    const aria = (await area.getAttribute("aria-label")) || "";
    let labelText = aria || placeholder || name || id;
    try {
      // String-only evaluate — Function args get tsx `__name` and crash in the page VM
      const labelled = (await area.evaluate(`(el) => {
          const eid = el.getAttribute("id");
          if (eid) {
            const lab = document.querySelector('label[for="' + CSS.escape(eid) + '"]');
            if (lab && lab.textContent) return lab.textContent.trim();
          }
          const parentLabel = el.closest("label");
          return (parentLabel && parentLabel.textContent ? parentLabel.textContent.trim() : "") || "";
        }`)) as string;
      if (labelled) labelText = labelled;
    } catch {
      /* ignore */
    }

    const question = (labelText || "Additional question").replace(/\s+/g, " ").trim();
    const blob = `${name} ${id} ${placeholder}`.toLowerCase();
    if (blob.includes("cover") && packet.candidate.summary) {
      if (await fillIfEmpty(page, `textarea >> nth=${i}`, packet.candidate.summary)) {
        report.filled.push(question);
        continue;
      }
    }

    let suggestion = "";
    let needsManual = true;
    try {
      const jobCtx = [
        packet.job?.title && `Title: ${packet.job.title}`,
        packet.job?.company && `Company: ${packet.job.company}`,
        packet.job?.location && `Location: ${packet.job.location}`,
        packet.job?.description_text && `JD: ${String(packet.job.description_text).slice(0, 1200)}`,
      ]
        .filter(Boolean)
        .join("\n");
      const sug = await api.suggest(question, jobCtx);
      suggestion = sug.answer || "";
      needsManual = sug.needs_manual || !suggestion;
      console.log(
        `AI/RAG for "${question.slice(0, 60)}…": confidence=${sug.confidence} manual=${needsManual}`
      );
      // Optional: Apple Foundation Model on this Mac if backend needs you / empty
      if ((needsManual || !suggestion) && process.env.APPLE_FM === "true") {
        const { appleFmSuggest } = await import("../ai/appleFm.js");
        const ctx = [
          `Name: ${packet.candidate.full_name}`,
          `City: ${packet.candidate.city || ""}`,
          `Summary: ${packet.candidate.summary || ""}`,
          jobCtx,
        ].join("\n");
        const fm = await appleFmSuggest(question, ctx);
        if (fm.used && fm.answer) {
          suggestion = fm.answer;
          needsManual = false;
          console.log(`[apple-fm] filled suggestion for “${question.slice(0, 40)}…”`);
        }
      }
    } catch (err) {
      console.warn("Suggest failed:", err);
    }

    const existing = await area.inputValue().catch(() => "");
    if (existing?.trim()) {
      report.skipped.push(question);
      continue;
    }

    // Never auto-fill a draft the backend flagged for you
    let answer = needsManual ? "" : suggestion;
    if ((needsManual || !suggestion) && interactive) {
      answer = await askHuman(question, suggestion);
      if (answer) {
        await api.saveAnswer(question, answer, packet.application_id);
        report.manualAnswers.push({ question, answer });
        console.log("Saved answer to memory for future applications.");
      }
    } else if (answer) {
      console.log(`Auto-filling from memory/docs: ${question.slice(0, 50)}`);
    } else {
      report.skipped.push(`${question} (needs you)`);
      continue;
    }

    if (answer) {
      try {
        await area.fill(answer);
        report.filled.push(question);
      } catch {
        report.skipped.push(question);
      }
    }
  }

  return report;
}
