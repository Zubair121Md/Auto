import type { Page } from "playwright";
import type { ApplyPacket } from "../api/backendClient.js";
import { api } from "../api/backendClient.js";
import { detectFields } from "./fieldDetector.js";
import { mapFieldsToValues } from "./fieldMapper.js";
import { heuristicAnswer } from "./smartAnswers.js";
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
  const fields = await detectFields(page, 120);
  const mapped = mapFieldsToValues(fields, packet);

  for (const item of mapped) {
    const f = item.field;
    if (item.value === "__CHECK__") continue;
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

async function draftFast(
  question: string,
  jobCtx: string,
  packet: ApplyPacket
): Promise<{ answer: string; needsManual: boolean; via: string }> {
  const local = heuristicAnswer(question, packet);
  if (local && local !== "__CHECK__") {
    return { answer: local, needsManual: false, via: "local" };
  }

  // Mac FM first (short)
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4_000);
    const res = await fetch("http://127.0.0.1:8787/suggest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, context: jobCtx }),
      signal: ctrl.signal,
    });
    clearTimeout(t);
    if (res.ok) {
      const body = (await res.json()) as { answer?: string; used?: boolean };
      if (body.used && body.answer) {
        return { answer: body.answer, needsManual: false, via: "mac" };
      }
    }
  } catch {
    /* offline */
  }

  try {
    const sug = await api.suggest(question, jobCtx, 8_000);
    return {
      answer: sug.answer || "",
      needsManual: sug.needs_manual || !sug.answer,
      via: "cloud",
    };
  } catch {
    return { answer: "", needsManual: true, via: "timeout" };
  }
}

/**
 * Detect unlabeled textareas / long text inputs.
 * Parallel + short timeouts — target whole step under ~30s.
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
  const maxQ = Math.min(count, 5);

  const jobCtx = [
    packet.job?.title && `Title: ${packet.job.title}`,
    packet.job?.company && `Company: ${packet.job.company}`,
    packet.job?.location && `Location: ${packet.job.location}`,
    packet.job?.description_text && `JD: ${String(packet.job.description_text).slice(0, 800)}`,
  ]
    .filter(Boolean)
    .join("\n");

  type Item = {
    i: number;
    question: string;
    isCover: boolean;
  };
  const items: Item[] = [];

  for (let i = 0; i < maxQ; i++) {
    const area = textareas.nth(i);
    const name = (await area.getAttribute("name")) || "";
    const id = (await area.getAttribute("id")) || "";
    const placeholder = (await area.getAttribute("placeholder")) || "";
    const aria = (await area.getAttribute("aria-label")) || "";
    let labelText = aria || placeholder || name || id;
    try {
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
    const blob = `${name} ${id} ${placeholder} ${question}`.toLowerCase();
    const existing = await area.inputValue().catch(() => "");
    if (existing?.trim()) {
      report.skipped.push(question);
      continue;
    }
    // Never auto-fill comments with RAG/KB dumps
    if (/candidate comments|additional (comments|info)|anything else/.test(blob)) {
      report.skipped.push(`${question} (left blank on purpose)`);
      continue;
    }
    items.push({ i, question, isCover: blob.includes("cover") });
  }

  // Cover letters from summary — instant
  for (const it of items.filter((x) => x.isCover)) {
    if (packet.candidate.summary) {
      if (await fillIfEmpty(page, `textarea >> nth=${it.i}`, packet.candidate.summary)) {
        report.filled.push(it.question);
      }
    }
  }

  const needAi = items.filter((x) => !x.isCover || !packet.candidate.summary);
  const drafts = await Promise.all(
    needAi.map(async (it) => {
      const d = await draftFast(it.question, jobCtx, packet);
      return { ...it, ...d };
    })
  );

  for (const d of drafts) {
    let answer = d.needsManual ? "" : d.answer;
    if ((d.needsManual || !d.answer) && interactive) {
      answer = await askHuman(d.question, d.answer);
      if (answer) {
        await api.saveAnswer(d.question, answer, packet.application_id).catch(() => undefined);
        report.manualAnswers.push({ question: d.question, answer });
      }
    } else if (answer) {
      console.log(`[questions] ${d.via}: ${d.question.slice(0, 50)}`);
    } else {
      report.skipped.push(`${d.question} (needs you)`);
      continue;
    }

    if (!answer) continue;
    try {
      await textareas.nth(d.i).fill(answer);
      report.filled.push(d.question);
    } catch {
      report.skipped.push(d.question);
    }
  }

  return report;
}
