const DEFAULT_API = "https://auto-6myx.onrender.com";

const ATS_URL =
  /greenhouse\.io|job-boards\.greenhouse|lever\.co|ashbyhq\.com|myworkdayjobs|smartrecruiters|icims\.com|grnh\.se|[?&]gh_jid=/i;

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.get(["alwaysOn", "apiBase", "autoFillOnAts"], (data) => {
    const patch = {};
    if (typeof data.alwaysOn === "undefined") patch.alwaysOn = true;
    if (!data.apiBase) patch.apiBase = DEFAULT_API;
    if (typeof data.autoFillOnAts === "undefined") patch.autoFillOnAts = true;
    if (Object.keys(patch).length) chrome.storage.sync.set(patch);
  });
});

/** Force reinject into Greenhouse iframes / SPA navigations */
async function injectTab(tabId) {
  try {
    await chrome.scripting.insertCSS({
      target: { tabId, allFrames: true },
      files: ["content.css"],
    });
  } catch {
    /* may already be there */
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ["selectBridge.js"],
      world: "MAIN",
    });
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ["autofill.js", "content.js"],
    });
  } catch (err) {
    console.warn("[ap] inject failed", err);
  }
}

chrome.webNavigation.onCompleted.addListener((details) => {
  if (!details.url || !ATS_URL.test(details.url)) return;
  injectTab(details.tabId);
});

chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
  if (!details.url || !ATS_URL.test(details.url)) return;
  injectTab(details.tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete") return;
  if (tab.url && ATS_URL.test(tab.url)) injectTab(tabId);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "fm-suggest") {
    draft(msg.question || "", msg.context || "")
      .then(sendResponse)
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }
  if (msg?.type === "sync-profile") {
    syncProfile()
      .then(sendResponse)
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }
  return false;
});

chrome.action.onClicked?.addListener?.(() => {
  /* popup handles UI */
});

async function draft(question, context) {
  // Mac FM first — 4s cap
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const local = await fetch("http://127.0.0.1:8787/suggest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, context }),
      signal: ctrl.signal,
    });
    clearTimeout(t);
    if (local.ok) {
      const body = await local.json();
      if (body.used && body.answer) {
        return { answer: body.answer, via: "mac" };
      }
    }
  } catch {
    /* offline */
  }

  const { apiBase } = await chrome.storage.sync.get(["apiBase"]);
  const base = (apiBase || DEFAULT_API).replace(/\/$/, "");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(`${base}/api/v1/agent/answers/suggest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, job_context: context || "" }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`Cloud suggest failed (${res.status})`);
    const data = await res.json();
    return {
      answer: data.answer || "",
      via: "cloud",
      needs_manual: data.needs_manual,
      confidence: data.confidence,
    };
  } finally {
    clearTimeout(t);
  }
}

async function syncProfile() {
  const { apiBase } = await chrome.storage.sync.get(["apiBase"]);
  const base = (apiBase || DEFAULT_API).replace(/\/$/, "");
  const res = await fetch(`${base}/api/v1/profile`);
  if (!res.ok) throw new Error(`Profile ${res.status}`);
  const data = await res.json();
  const edu = (data.education_json && data.education_json[0]) || {};
  const prefs = data.preferences_json || {};
  const profile = {
    full_name: data.full_name || "",
    email: data.email || "",
    phone: data.phone || "",
    city: data.city || "Bengaluru",
    linkedin_url: prefs.linkedin_url || "",
    notice_period: prefs.notice_period || "Immediate / 0 weeks",
    expected_lpa: prefs.expected_lpa || "",
    summary: data.professional_summary || "",
    school: edu.institution || edu.school || "VIT Chennai",
    degree: edu.degree || "Integrated M.Tech",
    discipline: edu.discipline || "Computer Science",
    gpa: edu.cgpa || edu.gpa || "7.78/10",
    start_year: String(edu.start_year || "2020"),
    end_year: String(edu.end_year || "2025"),
    start_month: "July",
    end_month: "May",
    years_exp: "0-1",
    office: "Bangalore",
    region: "Asia",
  };
  await chrome.storage.sync.set({ profile });
  return { ok: true, profile };
}
