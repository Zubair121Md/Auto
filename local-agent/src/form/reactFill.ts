/**
 * Greenhouse / React-controlled fields: set value the way the framework expects,
 * and for dropdowns — open the control, read options, click the match.
 */
import type { Locator, Page } from "playwright";

const SET_VALUE_JS = `(el, value) => {
  if (!el) return false;
  var tag = (el.tagName || "").toLowerCase();
  var proto = tag === "textarea"
    ? window.HTMLTextAreaElement.prototype
    : window.HTMLInputElement.prototype;
  var desc = Object.getOwnPropertyDescriptor(proto, "value");
  if (desc && desc.set) desc.set.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new Event("blur", { bubbles: true }));
  return true;
}`;

export async function fillReactInput(locator: Locator, value: string): Promise<boolean> {
  if (!value) return false;
  try {
    await locator.scrollIntoViewIfNeeded().catch(() => undefined);
    await locator.click({ timeout: 2500 }).catch(() => undefined);
    await locator.fill("").catch(() => undefined);
    const ok = await locator.evaluate(SET_VALUE_JS, value).catch(() => false);
    if (!ok) {
      await locator.fill(value, { timeout: 3000 });
    }
    let current = await locator.inputValue().catch(() => "");
    if (current?.trim() === value.trim()) return true;
    // Greenhouse often needs real keystrokes for React controlled inputs
    await locator.fill("").catch(() => undefined);
    await locator.pressSequentially(value, { delay: 12 }).catch(async () => {
      await locator.fill(value, { force: true });
    });
    await locator.press("Tab").catch(() => undefined);
    current = await locator.inputValue().catch(() => "");
    return Boolean(current?.trim());
  } catch {
    return false;
  }
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Prefer option whose text matches any candidate (exact → startsWith → includes). */
export function bestOptionIndex(options: string[], candidates: string[]): number {
  const cleaned = options.map((o) => o.replace(/\s+/g, " ").trim());
  for (const want of candidates) {
    const w = want.trim().toLowerCase();
    if (!w) continue;
    let i = cleaned.findIndex((o) => o.toLowerCase() === w);
    if (i >= 0) return i;
    i = cleaned.findIndex((o) => new RegExp(`^${escapeRe(want)}\\b`, "i").test(o));
    if (i >= 0) return i;
  }
  for (const want of candidates) {
    const w = want.trim().toLowerCase();
    if (!w || w.length < 2) continue;
    const i = cleaned.findIndex(
      (o) => o.toLowerCase().includes(w) || w.includes(o.toLowerCase())
    );
    if (i >= 0 && cleaned[i] && !/^select/i.test(cleaned[i])) return i;
  }
  return -1;
}

/**
 * Native <select>: open conceptually via selectOption + fire change for React.
 * Also try clicking the matching option node if present.
 */
export async function fillNativeSelect(
  locator: Locator,
  candidates: string[]
): Promise<string | null> {
  const options = await locator.locator("option").allInnerTexts().catch(() => [] as string[]);
  if (!options.length) return null;
  const idx = bestOptionIndex(options, candidates);
  if (idx < 0) return null;
  const label = options[idx].replace(/\s+/g, " ").trim();
  try {
    await locator.selectOption({ index: idx });
  } catch {
    await locator.selectOption({ label }).catch(() => undefined);
  }
  await locator
    .evaluate(`(el) => {
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.blur();
    }`)
    .catch(() => undefined);
  return label;
}

/**
 * Custom / Greenhouse dropdown: click to open → click visible option.
 */
export async function fillDropdownByClick(
  page: Page,
  locator: Locator,
  candidates: string[]
): Promise<string | null> {
  await locator.scrollIntoViewIfNeeded().catch(() => undefined);
  await locator.click({ timeout: 3000 }).catch(() => undefined);
  await page.waitForTimeout(200).catch(() => undefined);

  for (const want of candidates) {
    if (!want.trim()) continue;
    const re = new RegExp(escapeRe(want.trim()).slice(0, 48), "i");
    const option = page
      .locator('[role="option"]:visible, [role="listbox"] [role="option"]:visible, li[role="option"]:visible')
      .filter({ hasText: re })
      .first();
    if ((await option.count().catch(() => 0)) > 0) {
      try {
        await option.click({ timeout: 2500 });
        return want;
      } catch {
        /* try next */
      }
    }
    // Greenhouse sometimes uses plain <div> / <li> in a menu
    const loose = page.locator(`div[class*="select"]:visible, ul[class*="menu"]:visible li:visible`).filter({
      hasText: re,
    }).first();
    if ((await loose.count().catch(() => 0)) > 0) {
      try {
        await loose.click({ timeout: 2000 });
        return want;
      } catch {
        /* next */
      }
    }
  }

  // Typeahead combobox: type then Enter / click first option
  const typeVal = candidates[0]?.split(",")[0]?.trim() || "";
  if (typeVal) {
    await locator.fill(typeVal).catch(() => fillReactInput(locator, typeVal));
    await page.waitForTimeout(250).catch(() => undefined);
    const opt = page.getByRole("option", { name: new RegExp(escapeRe(typeVal).slice(0, 32), "i") }).first();
    try {
      await opt.click({ timeout: 2000 });
      return typeVal;
    } catch {
      await page.keyboard.press("Enter").catch(() => undefined);
      return typeVal;
    }
  }
  // Close if we opened nothing useful
  await page.keyboard.press("Escape").catch(() => undefined);
  return null;
}

/** Click a radio / checkbox option by visible label text (Squarepoint office list). */
export async function clickChoiceByLabel(
  page: Page,
  candidates: string[]
): Promise<string | null> {
  for (const want of candidates) {
    if (!want.trim()) continue;
    const re = new RegExp(`^\\s*${escapeRe(want.trim())}\\s*$`, "i");
    // label text next to radio
    const byLabel = page.getByLabel(re).first();
    if ((await byLabel.count().catch(() => 0)) > 0) {
      try {
        await byLabel.check({ force: true, timeout: 2000 });
        return want;
      } catch {
        await byLabel.click({ force: true }).catch(() => undefined);
        return want;
      }
    }
    const label = page.locator("label:visible").filter({ hasText: re }).first();
    if ((await label.count().catch(() => 0)) > 0) {
      try {
        await label.click({ timeout: 2000 });
        return want;
      } catch {
        /* next */
      }
    }
    const radio = page.getByRole("radio", { name: re }).first();
    if ((await radio.count().catch(() => 0)) > 0) {
      await radio.check({ force: true }).catch(() => radio.click({ force: true }));
      return want;
    }
  }
  return null;
}

/** Unified: select / combobox / listbox — always open/check options then click. */
export async function fillChoiceControl(
  page: Page,
  locator: Locator,
  candidates: string[]
): Promise<string | null> {
  const tag = await locator.evaluate(`(el) => (el.tagName || "").toLowerCase()`).catch(() => "");
  const role = (await locator.getAttribute("role").catch(() => "")) || "";

  if (tag === "select") {
    const viaNative = await fillNativeSelect(locator, candidates);
    if (viaNative) return viaNative;
  }

  // Some Greenhouse fields are select but visually custom — try click path too
  const viaClick = await fillDropdownByClick(page, locator, candidates);
  if (viaClick) return viaClick;

  if (role === "combobox" || tag === "input") {
    return fillDropdownByClick(page, locator, candidates);
  }
  return null;
}
