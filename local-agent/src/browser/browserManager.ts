import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

export type LaunchedBrowser = {
  context: BrowserContext;
  page: Page;
  profilePath: string;
  browser?: Browser;
};

/**
 * Visible Chromium with a local persistent profile.
 * Sessions stay on this machine — never sent to Render.
 */
export async function launchBrowser(): Promise<LaunchedBrowser> {
  const profilePath = path.resolve(
    process.env.BROWSER_PROFILE_PATH ?? "./data/browser-profile"
  );

  const context = await chromium.launchPersistentContext(profilePath, {
    headless: process.env.HEADLESS === "true",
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
