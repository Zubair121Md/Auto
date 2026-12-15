const DEFAULT_API = "https://auto-6myx.onrender.com";

const ATS_URL =
  /greenhouse\.io|job-boards\.greenhouse|lever\.co|ashbyhq\.com|myworkdayjobs|smartrecruiters|icims\.com|grnh\.se|[?&]gh_jid=/i;

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.get(["alwaysOn", "apiBase", "autoFillOnAts"], (data) => {
    const patch = {};
    if (typeof data.alwaysOn === "undefined") patch.alwaysOn = true;
    if (!data.apiBase) patch.apiBase = DEFAULT_API;
    // Default off — auto-running fill on every ATS load was disruptive.
    if (typeof data.autoFillOnAts === "undefined") patch.autoFillOnAts = false;
    if (Object.keys(patch).length) chrome.storage.sync.set(patch);
  });
});

/** Force reinject into Greenhouse iframes / SPA navigations (ATS only). */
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
      .catch((err) => sendResponse({ error: friendlyErr(err) }));
    return true;
  }
  if (msg?.type === "sync-profile") {
    syncProfile()
      .then(sendResponse)
      .catch((err) => sendResponse({ error: friendlyErr(err) }));
    return true;
  }
  return false;
});

function friendlyErr(err) {
  const s = String(err?.message || err || "");
  if (/abort|AbortError/i.test(s) || err?.name === "AbortError") {
    return "Suggestion timed out — try again, or paste a shorter question.";
  }
  return s;
}

function isAbort(err) {
  return err?.name === "AbortError" || /abort/i.test(String(err?.message || err || ""));
}

/** Instant local draft so situational Qs still work when FM/cloud abort. */
function localDraft(question, profile) {
  const q = String(question || "").toLowerCase();
  const name = (profile?.full_name || "").split(/\s+/)[0] || "I";
  const city = profile?.city || "Bengaluru";
  const school = profile?.school || "VIT Chennai";
  const degree = profile?.degree || "Integrated M.Tech";
  const discipline = profile?.discipline || "Computer Science";
  const summary = (profile?.summary || "").trim();

  if (/why (are you|you'?re) interested|interest(ed)? in (this )?(opportunity|role|position)|why (do you want|this (role|job|opportunity))|skills you possess that align|align(ed)? to this role/.test(q)) {
    const base =
      summary ||
      `${name} recently completed ${degree} in ${discipline} at ${school}, based in ${city}.`;
    return (
      `${base} I'm interested in this opportunity because it matches my skills in Python, data analysis, and building practical software, and I want to grow in a product/engineering environment. ` +
      `I bring strong fundamentals, quick learning, and a bias for clear, reliable work — and I'm ready to contribute from day one.`
    );
  }
  if (/tell me about yourself|introduce yourself|walk me through your background/.test(q)) {
    return (
      summary ||
      `I'm a ${degree} (${discipline}) graduate from ${school}, based in ${city}. I focus on Python, analytics, and shipping clean solutions. Looking for a junior role where I can learn fast and contribute immediately.`
    );
  }
  if (/why (should we )?hire you|why you('| a)re a (good|great) fit/.test(q)) {
    return `I combine solid ${discipline} fundamentals with hands-on Python/analytics work, clear communication, and ownership. As a junior candidate I'm reliable, coachable, and ready to execute — which is a strong fit for this role.`;
  }
  if (/tight deadline|handle pressure|prioriti[sz]e/.test(q)) {
    return `I break work into clear milestones, communicate early if scope slips, and ship the highest-impact pieces first. Under deadlines I stay calm, ask for priorities, and deliver a solid, tested outcome.`;
  }
  if (/project you'?re proud|proud of|walk me through a project/.test(q)) {
    return (
      summary.slice(0, 600) ||
      `A project I'm proud of used Python and structured problem-solving end-to-end — defining the goal, iterating quickly, and documenting results so others could reuse the work.`
    );
  }
  return "";
}

async function fetchJson(url, body, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

async function draft(question, context) {
  const { profile } = await chrome.storage.sync.get(["profile"]);
  const local = localDraft(question, profile || {});

  // Mac FM first — short cap; ignore abort and continue
  try {
    const body = await fetchJson("http://127.0.0.1:8787/suggest", { question, context }, 3500);
    if (body.used && body.answer) return { answer: body.answer, via: "mac" };
  } catch (err) {
    if (!isAbort(err)) {
      /* offline / refused — fine */
    }
  }

  // Cloud — longer timeout (Render cold starts)
  try {
    const { apiBase } = await chrome.storage.sync.get(["apiBase"]);
    const base = (apiBase || DEFAULT_API).replace(/\/$/, "");
    const data = await fetchJson(
      `${base}/api/v1/agent/answers/suggest`,
      { question, job_context: context || "" },
      25000
    );
    if (data.answer) {
      return {
        answer: data.answer,
        via: "cloud",
        needs_manual: data.needs_manual,
        confidence: data.confidence,
      };
    }
  } catch (err) {
    if (local) return { answer: local, via: "local" };
    throw new Error(friendlyErr(err));
  }

  if (local) return { answer: local, via: "local" };
  return {
    answer: "",
    via: "none",
    needs_manual: true,
  };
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
