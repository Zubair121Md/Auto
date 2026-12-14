import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

export type LaunchedBrowser = {
  context: BrowserContext;
  page: Page;
  profilePath: string;
  browser?: Browser;
};

export type LaunchOpts = {
  /** Assist must be visible so you can finish submit. Defaults to false (headed). */
  headless?: boolean;
};

function clearProfileLocks(profilePath: string): void {
  for (const name of ["SingletonLock", "SingletonCookie", "SingletonSocket", "lockfile"]) {
    const p = path.join(profilePath, name);
    try {
      if (fs.existsSync(p)) fs.rmSync(p, { force: true });
    } catch {
      /* ignore */
    }
  }
}

/**
 * Headed Chromium for assist only (when you queue Assist).
 */
export async function launchBrowser(opts: LaunchOpts = {}): Promise<LaunchedBrowser> {
  const headless = opts.headless === true;
  const usePersistent = process.env.USE_PERSISTENT_PROFILE === "true";

  if (usePersistent) {
    const profilePath = path.resolve(
      process.env.BROWSER_PROFILE_PATH ?? "./data/browser-profile"
    );
    fs.mkdirSync(profilePath, { recursive: true });
    clearProfileLocks(profilePath);
    try {
      const context = await chromium.launchPersistentContext(profilePath, {
        headless,
        viewport: { width: 1440, height: 900 },
        acceptDownloads: true,
        args: ["--disable-blink-features=AutomationControlled"],
      });
      const page = context.pages()[0] ?? (await context.newPage());
      return { context, page, profilePath };
    } catch (err) {
      console.warn(
        "[browser] Persistent profile busy — falling back to fresh Chromium:",
        String(err).slice(0, 160)
      );
    }
  }

  const browser = await chromium.launch({
    headless,
    args: ["--disable-blink-features=AutomationControlled"],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });
  const page = await context.newPage();
  return { context, page, profilePath: "(ephemeral-assist)", browser };
}

/**
 * Verify browser — always headless. Prefer HTTP-only (see VERIFY_USE_BROWSER).
 * Uses --headless=new so macOS Dock does not flash "Chrome for Testing".
 */
export async function launchVerifyBrowser(): Promise<LaunchedBrowser> {
  const browser = await chromium.launch({
    headless: true,
    args: [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      "--mute-audio",
    ],
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    userAgent: "ApplyPilotBot/1.0",
  });
  const page = await context.newPage();
  return { context, page, profilePath: "(ephemeral-verify)", browser };
}

export function normalizeJobUrl(raw: string | undefined | null): string {
  let url = (raw || "").trim();
  if (!url || url === "about:blank") return "";
  if (!/^https?:\/\//i.test(url)) {
    url = `https://${url.replace(/^\/+/, "")}`;
  }
  try {
    const u = new URL(url);
    if (!u.hostname || u.protocol === "about:") return "";
    return u.toString();
  } catch {
    return "";
  }
}

export async function openUrl(page: Page, url: string): Promise<void> {
  const target = normalizeJobUrl(url);
  if (!target) {
    throw new Error(`Invalid job URL (refusing about:blank): ${url || "(empty)"}`);
  }
  console.log(`[browser] Navigating → ${target}`);
  const resp = await page.goto(target, { waitUntil: "domcontentloaded", timeout: 45_000 });
  console.log(`[browser] Loaded ${page.url()} status=${resp?.status() ?? "?"}`);
  if (page.url().startsWith("about:")) {
    throw new Error(`Navigation stayed on about:blank for ${target}`);
  }
}
