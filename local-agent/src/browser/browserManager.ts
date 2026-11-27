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

/**
 * Chromium with a local persistent profile.
 * Assist always opens headed unless you force headless:true (not recommended).
 * Sessions stay on this machine — never sent to Render.
 */
export async function launchBrowser(opts: LaunchOpts = {}): Promise<LaunchedBrowser> {
  const profilePath = path.resolve(
    process.env.BROWSER_PROFILE_PATH ?? "./data/browser-profile"
  );

  // Never trust HEADLESS=true for form fill — that causes "Running" with zero fills.
  const headless = opts.headless === true;

  const context = await chromium.launchPersistentContext(profilePath, {
    headless,
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });

  const page = context.pages()[0] ?? (await context.newPage());
  return { context, page, profilePath };
}

/** Lightweight headless browser for fast posting checks (no profile). */
export async function launchVerifyBrowser(): Promise<LaunchedBrowser> {
  const browser = await chromium.launch({
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    userAgent: "ApplyPilotBot/1.0",
  });
  const page = await context.newPage();
  return { context, page, profilePath: "(ephemeral)", browser };
}

export async function openUrl(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
}
