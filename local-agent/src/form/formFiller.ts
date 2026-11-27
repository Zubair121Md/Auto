import type { Page } from "playwright";
import type { ApplyPacket } from "../api/backendClient.js";
import { api } from "../api/backendClient.js";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

type FillReport = {
  filled: string[];
  skipped: string[];
  manualAnswers: { question: string; answer: string }[];
};

function labelFor(el: { name?: string | null; id?: string | null; placeholder?: string | null }) {
  return `${el.name || ""} ${el.id || ""} ${el.placeholder || ""}`.toLowerCase();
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

/** Fill common profile fields on supported ATS pages. */
export async function fillKnownFields(page: Page, packet: ApplyPacket): Promise<string[]> {
  const c = packet.candidate;
  const filled: string[] = [];
  const attempts: [string, string][] = [
    ('input[name*="name" i], input[autocomplete="name"], input[id*="name" i]', c.full_name),
    ('input[type="email"], input[name*="email" i], input[autocomplete="email"]', c.email),
    ('input[type="tel"], input[name*="phone" i], input[autocomplete="tel"]', c.phone || ""),
    ('input[name*="city" i], input[name*="location" i]', c.city || ""),
    ('input[name*="linkedin" i]', c.linkedin_url || ""),
    ('input[name*="github" i]', c.github_url || ""),
  ];

  for (const [sel, value] of attempts) {
    if (await fillIfEmpty(page, sel, value)) filled.push(sel);
  }
  return filled;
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

/**
 * Detect unlabeled textareas / long text inputs and use RAG + manual save.
 */
export async function handleOpenQuestions(
  page: Page,
  packet: ApplyPacket
): Promise<FillReport> {
  const report: FillReport = { filled: [], skipped: [], manualAnswers: [] };
  const textareas = page.locator("textarea:visible");
  const count = await textareas.count();

  for (let i = 0; i < Math.min(count, 8); i++) {
    const area = textareas.nth(i);
    const name = (await area.getAttribute("name")) || "";
    const id = (await area.getAttribute("id")) || "";
    const placeholder = (await area.getAttribute("placeholder")) || "";
    const aria = (await area.getAttribute("aria-label")) || "";
    // Try associated label
    let labelText = aria || placeholder || name || id;
    try {
      const labelled = await area.evaluate((el) => {
        const id = el.getAttribute("id");
        if (id) {
          const lab = document.querySelector(`label[for="${CSS.escape(id)}"]`);
          if (lab?.textContent) return lab.textContent.trim();
        }
        const parentLabel = el.closest("label");
        return parentLabel?.textContent?.trim() || "";
      });
      if (labelled) labelText = labelled;
    } catch {
      /* ignore */
    }

    const question = (labelText || "Additional question").replace(/\s+/g, " ").trim();
    const blob = labelFor({ name, id, placeholder });
    if (blob.includes("cover") && packet.candidate.summary) {
      if (await fillIfEmpty(page, `textarea >> nth=${i}`, packet.candidate.summary)) {
        report.filled.push(question);
        continue;
      }
    }

    let suggestion = "";
    let needsManual = true;
    try {
      const sug = await api.suggest(question);
      suggestion = sug.answer || "";
      needsManual = sug.needs_manual || !suggestion;
      console.log(
        `RAG for "${question.slice(0, 60)}…": confidence=${sug.confidence} manual=${needsManual}`
      );
    } catch (err) {
      console.warn("Suggest failed:", err);
    }

    const existing = await area.inputValue().catch(() => "");
    if (existing?.trim()) {
      report.skipped.push(question);
      continue;
    }

    let answer = suggestion;
    if (needsManual || !suggestion) {
      answer = await askHuman(question, suggestion);
      if (answer) {
        await api.saveAnswer(question, answer, packet.application_id);
        report.manualAnswers.push({ question, answer });
        console.log("Saved answer to memory for future applications.");
      }
    } else {
      // High-confidence: still show once in console
      console.log(`Auto-filling from memory/docs: ${question.slice(0, 50)}`);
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
