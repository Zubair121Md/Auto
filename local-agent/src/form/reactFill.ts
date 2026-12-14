/**
 * Greenhouse job-boards use react-select (role=combobox), not <select>.
 * Preferred offices are often checkbox groups. Fill by open → type → click option.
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
    await locator.evaluate(SET_VALUE_JS, value).catch(() => undefined);
    let current = await locator.inputValue().catch(() => "");
    if (current?.trim() === value.trim()) return true;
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

async function openReactSelect(page: Page, locator: Locator): Promise<Locator> {
  await locator.scrollIntoViewIfNeeded().catch(() => undefined);
  // Prefer the visual control shell (Greenhouse)
  const shell = locator.locator(
    'xpath=ancestor::div[contains(@class,"select-shell") or contains(@class,"select__control") or contains(@class,"-control")][1]'
  );
  if ((await shell.count().catch(() => 0)) > 0) {
    await shell.click({ timeout: 3000 }).catch(() => undefined);
  } else {
    await locator.click({ timeout: 3000 }).catch(() => undefined);
  }
  // Toggle chevron if still closed
  const toggle = locator.locator(
    'xpath=ancestor::div[contains(@class,"select-shell")][1]//button[@aria-label="Toggle flyout"]'
  );
  const expanded = await locator.getAttribute("aria-expanded").catch(() => "false");
  if (expanded !== "true" && (await toggle.count().catch(() => 0)) > 0) {
    await toggle.click({ timeout: 2000 }).catch(() => undefined);
  }
  await page.waitForTimeout(350).catch(() => undefined);
  return locator;
}

async function clickMatchingOption(page: Page, candidates: string[]): Promise<string | null> {
  const options = page.locator(
    '[role="option"]:visible, [id*="-option-"]:visible, div[class*="select__option"]:visible'
  );
  const count = await options.count().catch(() => 0);
  if (!count) return null;

  const texts: string[] = [];
  for (let i = 0; i < Math.min(count, 80); i++) {
    texts.push(((await options.nth(i).innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim());
  }

  const idx = bestOptionIndex(texts, candidates);
  if (idx >= 0) {
    await options.nth(idx).click({ timeout: 3000 });
    return texts[idx];
  }
  return null;
}

/**
 * Greenhouse react-select: click control → type filter → click option.
 */
export async function fillReactSelect(
  page: Page,
  locator: Locator,
  candidates: string[]
): Promise<string | null> {
  const wants = candidates.map((c) => c.trim()).filter(Boolean);
  if (!wants.length) return null;

  await openReactSelect(page, locator);

  // Already open with full list — try click without typing first
  let hit = await clickMatchingOption(page, wants);
  if (hit) return hit;

  for (const want of wants) {
    const typeVal = want.split(",")[0].trim();
    // Focus the combobox input (may be the locator itself)
    const input =
      (await locator.getAttribute("role")) === "combobox"
        ? locator
        : locator.locator('input.select__input, input[role="combobox"]').first();

    const target = (await input.count()) > 0 ? input : locator;
    await target.click({ timeout: 2000 }).catch(() => undefined);
    await target.fill("").catch(() => undefined);
    await target.pressSequentially(typeVal, { delay: 18 }).catch(async () => {
      await target.fill(typeVal).catch(() => undefined);
    });
    await page.waitForTimeout(450).catch(() => undefined);

    hit = await clickMatchingOption(page, [typeVal, ...wants]);
    if (hit) return hit;

    // First filtered option
    const first = page.locator('[role="option"]:visible').first();
    if ((await first.count().catch(() => 0)) > 0) {
      const text = ((await first.innerText().catch(() => "")) || "").trim();
      if (text && !/^select/i.test(text) && !/^no options/i.test(text)) {
        await first.click({ timeout: 2000 }).catch(() => undefined);
        return text;
      }
    }
    await page.keyboard.press("Enter").catch(() => undefined);
    await page.waitForTimeout(200).catch(() => undefined);
    // Did value stick on the single-value display?
    const shown = await page
      .locator(".select__single-value:visible, [class*='singleValue']:visible")
      .last()
      .innerText()
      .catch(() => "");
    if (shown && wants.some((w) => shown.toLowerCase().includes(w.toLowerCase().slice(0, 6)))) {
      return shown;
    }
  }

  await page.keyboard.press("Escape").catch(() => undefined);
  return null;
}

/** @deprecated path — use fillReactSelect */
export async function fillDropdownByClick(
  page: Page,
  locator: Locator,
  candidates: string[]
): Promise<string | null> {
  return fillReactSelect(page, locator, candidates);
}

/** Click checkbox/radio by visible label (Squarepoint office list uses checkboxes). */
export async function clickChoiceByLabel(
  page: Page,
  candidates: string[]
): Promise<string | null> {
  for (const want of candidates) {
    if (!want.trim()) continue;
    const re = new RegExp(escapeRe(want.trim()), "i");

    // Checkbox/radio whose nearest label or sibling text matches
    const labeled = page.locator("label:visible").filter({ hasText: re }).first();
    if ((await labeled.count().catch(() => 0)) > 0) {
      const input = labeled.locator('input[type="checkbox"], input[type="radio"]').first();
      if ((await input.count()) > 0) {
        await input.check({ force: true }).catch(() => input.click({ force: true }));
      } else {
        await labeled.click({ timeout: 2000 }).catch(() => undefined);
      }
      return want;
    }

    const byLabel = page.getByLabel(re).first();
    if ((await byLabel.count().catch(() => 0)) > 0) {
      await byLabel.check({ force: true }).catch(() => byLabel.click({ force: true }));
      return want;
    }

    const radio = page.getByRole("radio", { name: re }).first();
    if ((await radio.count().catch(() => 0)) > 0) {
      await radio.check({ force: true }).catch(() => radio.click({ force: true }));
      return want;
    }
    const box = page.getByRole("checkbox", { name: re }).first();
    if ((await box.count().catch(() => 0)) > 0) {
      await box.check({ force: true }).catch(() => box.click({ force: true }));
      return want;
    }
  }
  return null;
}

/** Unified entry: native select OR Greenhouse react-select combobox. */
export async function fillChoiceControl(
  page: Page,
  locator: Locator,
  candidates: string[]
): Promise<string | null> {
  const tag = await locator.evaluate(`(el) => (el.tagName || "").toLowerCase()`).catch(() => "");
  const role = (await locator.getAttribute("role").catch(() => "")) || "";
  const cls = (await locator.getAttribute("class").catch(() => "")) || "";

  if (tag === "select") {
    const viaNative = await fillNativeSelect(locator, candidates);
    if (viaNative) return viaNative;
  }

  if (
    role === "combobox" ||
    cls.includes("select__input") ||
    tag === "input" ||
    tag === "div"
  ) {
    return fillReactSelect(page, locator, candidates);
  }

  return fillReactSelect(page, locator, candidates);
}
