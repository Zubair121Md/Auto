/**
 * Single-pass form fill: one DOM scan, direct fills, each dropdown opened once
 * and its real option clicked. No fixed sleeps — waits only for options to render.
 */
import type { Page } from "playwright";
import type { ApplyPacket } from "../api/backendClient.js";
import { indiaLocalPhone, ruleAnswer } from "./fieldMapper.js";
import { choiceCandidates, heuristicAnswer } from "./smartAnswers.js";

type Scanned = {
  id: string;
  name: string;
  kind: "text" | "textarea" | "combo" | "select" | "checkbox" | "radio" | "file";
  label: string;
  group: string;
  required: boolean;
  filled: boolean;
};

const SCAN = `(() => {
  var out = [];
  var clean = function (s) { return String(s || "").replace(/\\s+/g, " ").trim(); };
  document.querySelectorAll("input, textarea, select").forEach(function (el) {
    var type = (el.type || "").toLowerCase();
    if (type === "hidden" || type === "submit" || type === "button") return;
    if (/requiredInput|iti__search/.test(el.className || "")) return;
    var r = el.getBoundingClientRect();
    if (type !== "file" && (r.width < 2 || r.height < 2)) return;
    var role = el.getAttribute("role");
    var kind = el.tagName === "TEXTAREA" ? "textarea" : el.tagName === "SELECT" ? "select"
      : role === "combobox" ? "combo" : type === "checkbox" ? "checkbox" : type === "radio" ? "radio"
      : type === "file" ? "file" : "text";
    var lab = (el.labels && el.labels[0] && el.labels[0].textContent) || "";
    if (!lab && el.getAttribute("aria-labelledby")) {
      var ref = document.getElementById(el.getAttribute("aria-labelledby").split(" ")[0]);
      lab = ref ? ref.textContent : "";
    }
    var fs = el.closest("fieldset");
    var legend = fs && fs.querySelector("legend");
    var group = legend ? legend.textContent : "";
    var filled;
    if (kind === "combo") {
      var ctl = el.closest("[class*=control]");
      var shell = el.closest(".select-shell") || (ctl && ctl.parentElement);
      filled = !!(shell && shell.querySelector("[class*=single-value], [class*=singleValue], [class*=multi-value], [class*=multiValue]"));
    } else if (kind === "checkbox" || kind === "radio") {
      filled = el.checked;
    } else if (kind === "file") {
      filled = !!(el.files && el.files.length);
    } else {
      filled = !!clean(el.value);
    }
    var text = clean(lab || el.getAttribute("aria-label") || el.placeholder || "");
    out.push({
      id: el.id || "", name: el.name || "", kind: kind,
      label: text, group: clean(group),
      required: el.required || el.getAttribute("aria-required") === "true" || /\\*\\s*$/.test(text) || /\\*/.test(group),
      filled: filled
    });
  });
  return out;
})()`;

function norm(s: string): string {
  return s.toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
}

function escRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Index of the best option for the first candidate that matches as a whole word; -1 if none. */
export function bestOption(options: string[], candidates: string[]): number {
  for (const cand of candidates) {
    const c = norm(cand);
    if (!c) continue;
    let best = -1;
    let bestScore = 0;
    options.forEach((raw, i) => {
      const o = norm(raw);
      let s = 0;
      if (o === c) s = 100;
      else if (new RegExp(`^${escRe(c)}(?=[\\s,(/+-]|$)`).test(o)) s = 90 - o.length / 100;
      else if (new RegExp(`(^|[^a-z0-9])${escRe(c)}([^a-z0-9]|$)`).test(o)) s = 70 - o.length / 100;
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    });
    if (best >= 0) return best;
  }
  return -1;
}

function candidatesFor(value: string, label: string): string[] {
  const v = value.trim();
  const out = [v];
  const l = label.toLowerCase();
  if (/bangalore|bengaluru/i.test(v)) out.push("Bengaluru", "Bangalore", "Karnataka");
  if (/^india$/i.test(v)) out.push("India");
  if (/vit|vellore/i.test(v) || /\bschool\b|university|institution/.test(l))
    out.unshift("Vellore Institute of Technology"), out.push("VIT University", "VIT", "Other");
  if (/m\.?tech|master/i.test(v) || /\bdegree\b/.test(l)) out.push("Master's Degree", "Master", "Master of Technology");
  if (/computer science/i.test(v)) out.push("Computer Science", "Computer Engineering");
  if (/^no$/i.test(v)) out.push("No", "I do not", "Will not require");
  if (/^yes$/i.test(v)) out.push("Yes", "I understand", "I agree", "Agree", "Acknowledge", "Opt in", "Accept");
  if (/0-1/.test(v)) out.push("0-1", "0 - 1", "Less than 1", "<1", "0-2", "0", "1");
  if (/not applicable|n\/a/i.test(v)) out.push("Not applicable", "N/A", "NA", "None of the above", "Does not apply", "Other");
  if (/^asia$/i.test(v)) out.push("Asia", "APAC", "Asia Pacific", "India", "South Asia");
  if (/linkedin/i.test(v)) out.push("LinkedIn");
  return [...new Set(out.filter(Boolean))];
}

/** Short type-ahead queries for async dropdowns (school search etc.). */
function queriesFor(cands: string[]): string[] {
  return [...new Set(cands.filter((c) => c.length > 1 && !/^(other|yes|no)$/i.test(c)))].slice(0, 3);
}

function answerFor(f: Scanned, packet: ApplyPacket): { key: string; value: string } | null {
  const c = packet.candidate;
  const parts = (c.full_name || "").trim().split(/\s+/);
  if (f.id === "first_name") return { key: "first_name", value: parts[0] || "" };
  if (f.id === "last_name") return { key: "last_name", value: parts.slice(1).join(" ") };
  if (f.id === "email") return { key: "email", value: c.email || "" };
  if (f.id === "phone" || (f.kind === "text" && /\bphone\b|\bmobile\b/i.test(f.label)))
    return { key: "phone", value: indiaLocalPhone(c.phone || "") };
  const text = `${f.label} ${f.name} ${f.id}`;
  const h = heuristicAnswer(text, packet);
  if (h === "") return null;
  if (h) return { key: "heuristic", value: h };
  return ruleAnswer(text, packet);
}

/** Profile text that must never be typed into a dropdown (e.g. a consent question mentioning "email"). */
const IDENTITY_KEYS = new Set(["first_name", "last_name", "full_name", "email", "phone", "linkedin", "github", "summary"]);

const sel = (id: string) => `[id="${id.replace(/"/g, '\\"')}"]`;

async function readOptions(page: Page, optSel: string): Promise<string[]> {
  return page
    .locator(optSel)
    .evaluateAll((els) => els.map((e) => (e.textContent || "").trim()))
    .catch(() => [] as string[]);
}

const LOADING = '[class*="menu-notice--loading"], [class*="loading-indicator"]';

/**
 * Poll options until a candidate matches or the list settles. While empty, keeps waiting
 * through react-select's loading state; gives up early when the menu never opened or
 * says "No options" after `settleMs` (typed searches are debounced before they fetch).
 */
async function waitForMatch(page: Page, id: string, cands: string[], ms: number, settleMs: number) {
  const optSel = `[id^="react-select-${id}-option-"]`;
  const start = Date.now();
  let opts: string[] = [];
  let prev = "";
  for (;;) {
    opts = await readOptions(page, optSel);
    const idx = bestOption(opts, cands);
    if (idx >= 0) return { opts, idx };
    const sig = opts.join("|");
    if (opts.length && sig === prev) break;
    prev = sig;
    const elapsed = Date.now() - start;
    if (elapsed > ms) break;
    if (!opts.length && elapsed > settleMs && !(await page.locator(LOADING).count().catch(() => 0))) break;
    await page.waitForTimeout(50);
  }
  return { opts, idx: -1 };
}

async function pickCombo(page: Page, id: string, all: string[]): Promise<string | null> {
  // "Other" is a last resort: only after the real answers were searched for.
  const cands = all.filter((c) => !/^other$/i.test(c));
  const fallback = cands.length < all.length;
  const input = page.locator(sel(id));
  const optSel = `[id^="react-select-${id.replace(/"/g, '\\"')}-option-"]`;
  await input.focus({ timeout: 2_000 });
  await page.keyboard.press("ArrowDown");
  let { opts, idx } = await waitForMatch(page, id, cands, 3_000, 150);
  // Short static lists are complete on open; only search-as-you-type lists need queries.
  if (idx < 0 && (opts.length === 0 || opts.length >= 50)) {
    for (const q of queriesFor(cands)) {
      await input.fill(q);
      ({ opts, idx } = await waitForMatch(page, id, cands, 3_000, 400));
      if (idx >= 0) break;
    }
  }
  if (idx < 0 && fallback) {
    idx = bestOption(opts, ["Other"]);
    if (idx < 0) {
      await input.fill("Other");
      ({ opts, idx } = await waitForMatch(page, id, ["Other"], 3_000, 400));
    }
  }
  if (idx < 0) {
    await input.fill("").catch(() => undefined);
    await page.keyboard.press("Escape").catch(() => undefined);
    return null;
  }
  await page.locator(optSel).nth(idx).dispatchEvent("click");
  if (/\[\]$/.test(id)) await page.keyboard.press("Escape").catch(() => undefined);
  return opts[idx];
}

async function pickNativeSelect(page: Page, f: Scanned, cands: string[]): Promise<string | null> {
  const loc = page.locator(f.id ? sel(f.id) : `select[name="${f.name}"]`).first();
  const opts = await loc.locator("option").allInnerTexts();
  const idx = bestOption(opts, cands);
  if (idx < 0) return null;
  await loc.selectOption({ index: idx });
  return opts[idx];
}

export type FastFillResult = { filled: string[]; notes: string[] };

export async function fastFill(page: Page, packet: ApplyPacket): Promise<FastFillResult> {
  const filled: string[] = [];
  const notes: string[] = [];
  const t0 = Date.now();
  const fields = (await page.evaluate(SCAN)) as Scanned[];
  if (process.env.FILL_TIMING) console.log(`[fill] scan ${Date.now() - t0}ms (${fields.length} fields)`);

  const groups = new Map<string, Scanned[]>();
  for (const f of fields) {
    if (f.kind === "checkbox" || f.kind === "radio") {
      const k = f.name || f.id;
      groups.set(k, [...(groups.get(k) || []), f]);
    }
  }

  for (const f of fields) {
    if (f.filled || f.kind === "file" || f.kind === "checkbox" || f.kind === "radio") continue;
    const choice = f.kind === "combo" || f.kind === "select";
    const preset = choice ? choiceCandidates(f.label) : null;
    const ans = preset ? { key: "choice", value: preset[0] } : answerFor(f, packet);
    if (!ans?.value || ans.value === "__CHECK__") continue;
    if (choice && IDENTITY_KEYS.has(ans.key)) continue;
    const cands = preset || candidatesFor(ans.value, f.label);
    // Optional free text only gets explicit profile data, never guesses.
    if (!f.required && ans.key === "heuristic" && (f.kind === "text" || f.kind === "textarea")) continue;
    const short = f.label.slice(0, 40);
    const started = Date.now();
    try {
      if (f.kind === "combo") {
        const got = await pickCombo(page, f.id, cands);
        if (got) filled.push(`${short}=${got}`);
        else notes.push(`no option for ${short} ≈ ${ans.value}`);
      } else if (f.kind === "select") {
        const got = await pickNativeSelect(page, f, cands);
        if (got) filled.push(`${short}=${got}`);
        else notes.push(`no option for ${short} ≈ ${ans.value}`);
      } else {
        await page.locator(f.id ? sel(f.id) : `[name="${f.name}"]`).first().fill(ans.value, { timeout: 2_000 });
        filled.push(`${short}=${ans.value.slice(0, 30)}`);
      }
    } catch (err) {
      notes.push(`fail ${short}: ${String(err).split("\n")[0].slice(0, 80)}`);
    }
    if (process.env.FILL_TIMING) console.log(`[fill] ${Date.now() - started}ms ${f.kind} ${short}`);
  }

  for (const members of groups.values()) {
    if (members.some((m) => m.filled)) continue;

    const question = members[0].group || (members.length === 1 ? members[0].label : "");
    let target: Scanned | undefined;
    if (members.length === 1 && heuristicAnswer(members[0].label, packet) === "__CHECK__") {
      target = members[0];
    } else {
      const preset = members.length > 1 ? choiceCandidates(question) : null;
      const ans = preset ? null : heuristicAnswer(question, packet);
      if (ans === "__CHECK__") target = members[0];
      else if (preset || ans) {
        const idx = bestOption(members.map((m) => m.label), preset || candidatesFor(ans!, question));
        if (idx >= 0) target = members[idx];
      }
    }
    if (!target) {
      if (members[0].required) notes.push(`no answer for ${question.slice(0, 40)}`);
      continue;
    }
    await page
      .locator(sel(target.id))
      .check({ force: true, timeout: 2_000 })
      .then(() => filled.push(`${question.slice(0, 30) || "check"}=${target!.label.slice(0, 40)}`))
      .catch((err) => notes.push(`check failed ${target!.label.slice(0, 30)}: ${String(err).slice(0, 60)}`));
  }

  return { filled, notes };
}
