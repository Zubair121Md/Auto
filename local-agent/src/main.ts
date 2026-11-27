/**
 * ApplyPilot local agent — Phase A scaffold.
 *
 * Usage:
 *   npm run open
 *   npm run open -- https://boards.greenhouse.io/stripe
 *
 * Does NOT store job-site passwords or export cookies to the backend.
 */
import { launchBrowser, openUrl } from "./browser/browserManager.js";

const DEFAULT_URL = "https://boards.greenhouse.io/stripe";

async function main() {
  const argUrl = process.argv.find((a) => a.startsWith("http"));
  const url = argUrl || process.env.START_URL || DEFAULT_URL;

  console.log("ApplyPilot local agent");
  console.log("Opening visible Chromium with persistent profile…");
  console.log(`URL: ${url}`);
  console.log("Log in / CAPTCHA / MFA yourself in this window if asked.");
  console.log("Close the browser window when finished.\n");

  const { context, page, profilePath } = await launchBrowser();
  console.log(`Profile: ${profilePath}`);

  try {
    await openUrl(page, url);
    console.log("Page loaded. Browser will stay open until you close it.");
    // Keep process alive while the user interacts with the browser
    await new Promise<void>((resolve) => {
      context.on("close", () => resolve());
    });
  } finally {
    try {
      await context.close();
    } catch {
      /* already closed */
    }
    console.log("Browser closed.");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
