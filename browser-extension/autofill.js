/**
 * Instant DOM autofill — Greenhouse react-select + native fields.
 */
(function () {
  if (window.ApplyPilotAutofill) return;

  function setNativeValue(el, value) {
    const proto =
      el.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  function labelFor(el) {
    const id = el.getAttribute("id");
    if (id) {
      const lab = document.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (lab?.textContent) return lab.textContent.trim();
    }
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      return labelledBy
        .split(/\s+/)
        .map((lid) => document.getElementById(lid)?.textContent?.trim() || "")
        .filter(Boolean)
        .join(" ");
    }
    const parent = el.closest("label");
    if (parent?.textContent) return parent.textContent.trim();
    return (
      el.getAttribute("aria-label") ||
      el.getAttribute("placeholder") ||
      el.name ||
      el.id ||
      ""
    );
  }

  function blob(el) {
    return `${labelFor(el)} ${el.name || ""} ${el.id || ""} ${el.placeholder || ""}`
      .toLowerCase()
      .replace(/\s+/g, " ");
  }

  function indiaPhone(raw) {
    let d = String(raw || "").replace(/[^\d+]/g, "");
    if (d.startsWith("+91")) d = d.slice(3);
    else if (d.startsWith("91") && d.length > 10) d = d.slice(2);
    d = d.replace(/\D/g, "");
    return d.length > 10 ? d.slice(-10) : d;
  }

  function defaultProfile() {
    return {
      full_name: "Zubair Md Ishaq",
      email: "",
      phone: "",
      city: "Bengaluru",
      country: "India",
      linkedin_url: "",
      notice_period: "Immediate / 0 weeks",
      expected_lpa: "",
      summary: "",
      school: "VIT Chennai",
      degree: "Integrated M.Tech",
      discipline: "Computer Science",
      gpa: "7.78/10",
      start_year: "2020",
      end_year: "2025",
      start_month: "July",
      end_month: "May",
      years_exp: "0-1",
      office: "Bangalore",
      region: "Asia",
      research: "Data Analytics / Python / Applied ML",
    };
  }

  function answerFor(t, p) {
    if (/right to work|work rights|eligib\w* to work|authori[sz]ed to work|legally (authorized|entitled|eligible)/.test(t))
      return { select: ["unrestricted work rights", "I am a citizen", "Citizen", "authorized to work", "Yes"] };
    if (/(have you|did you) (ever |previously )?(worked|been employed) (at|for|with)|current or (former|previous) employee/.test(t))
      return { select: ["I have not worked", "have not", "Never", "No"] };
    if (/sms|whatsapp|text message/.test(t)) return { select: ["Yes"] };
    if (/\bgender\b/.test(t)) return { select: ["Man", "Male"] };
    if (/\brace\b|ethnicity/.test(t)) return { select: ["Asian - Indian", "Indian", "South Asian", "Asian"] };
    if (/hispanic|latino/.test(t)) return { select: ["No"] };
    if (/veteran/.test(t)) return { select: ["I am not a protected veteran", "not a protected veteran", "No"] };
    if (/disabilit|sexual orientation|transgender/.test(t))
      return { select: ["I don't wish to answer", "I do not wish to answer", "Prefer not to say", "Decline"] };
    if (/privacy|data protection|acknowledg|i confirm|consent/.test(t))
      return { check: true, select: ["Yes", "I acknowledge", "Acknowledge", "I agree", "I confirm", "Accept"] };
    if (/audio or video recording|recording is conducted/.test(t))
      return { select: ["Yes", "I understand", "Agree", "Acknowledge", "Opt in", "Accept"] };
    if (/work sponsorship|require sponsorship/.test(t))
      return { select: ["No", "I do not", "Will not"] };
    if (/preferred.*(office|location)|squarepoint office/.test(t))
      return { select: [p.office || "Bangalore", "Bengaluru"], checkLabel: p.office || "Bangalore" };
    if (/region you are currently|currently located in/.test(t))
      return { select: [p.region || "Asia", "India", "South Asia", "APAC"] };
    if (/immigration status.*(singapore|hong kong)|singapore and hong kong/.test(t))
      return { select: ["Not applicable", "N/A", "None of the above", "Does not apply"] };
    if (/employment pass|employed in singapore/.test(t))
      return { select: ["No", "N/A", "Not applicable"] };
    if (/government scholarship|serve the bond/.test(t)) return { text: "No" };
    if (/how did you hear/.test(t)) return { select: ["LinkedIn", "Company website", "Other"] };
    if (/years? (of )?experience|experience in related/.test(t))
      return { select: ["0-1", "Less than 1", "0-2", "Entry"], text: p.years_exp };
    if (/\bgpa\b|grade point|cgpa/.test(t)) return { text: p.gpa || "7.78/10" };
    if (/primary focus|research\/work/.test(t))
      return { text: p.research || "Data Analytics / Python / Applied ML" };
    if (/notice period|non[- ]compete/.test(t))
      return { text: p.notice_period || "Immediate / 0 weeks" };
    if (/target start|when can you (start|join)/.test(t)) return { text: "Immediate / ASAP" };
    if (/publications|google scholar/.test(t))
      return { text: "N/A — no peer-reviewed publications yet." };
    if (/\bschool\b|\buniversity\b|\binstitution\b/.test(t))
      return { select: ["Vellore Institute of Technology", p.school, "VIT University", "VIT", "Other"], text: p.school };
    if (/\bdegree\b/.test(t))
      return { select: [p.degree, "Master's Degree", "Master of Technology", "M.Tech", "Master"], text: p.degree };
    if (/\bdiscipline\b|field of study|\bmajor\b/.test(t))
      return { select: [p.discipline, "Computer Science"], text: p.discipline };
    if (/start date month|start month/.test(t))
      return { select: [p.start_month || "July", "Jul", "07"] };
    if (/start date year|start year/.test(t))
      return { select: [String(p.start_year || "2020")], text: String(p.start_year || "2020") };
    if (/end date month|end month/.test(t))
      return { select: [p.end_month || "May", "05"] };
    if (/end date year|end year/.test(t))
      return { select: [String(p.end_year || "2025")], text: String(p.end_year || "2025") };
    if (/first[\s_-]*name|given[\s_-]*name/.test(t))
      return { text: (p.full_name || "").split(/\s+/)[0] || "" };
    if (/last[\s_-]*name|family[\s_-]*name|surname/.test(t))
      return { text: (p.full_name || "").trim().split(/\s+/).slice(1).join(" ") };
    if (/\bemail\b/.test(t)) return { text: p.email || "" };
    if (/phone.*country|country.*code|dial/.test(t))
      return { select: ["India", "+91", "India (+91)"] };
    if (/\bphone\b|\bmobile\b|\btel\b/.test(t) && !/country/.test(t))
      return { text: indiaPhone(p.phone) };
    if (/^country\b|country of residence/.test(t))
      return { select: ["India", "IN"], text: "India" };
    if (/\bcity\b|location \(city\)|candidate-location|current city/.test(t) && !/office/.test(t))
      return {
        select: [p.city, "Bengaluru", "Bangalore", "Bangalore, Karnataka, India"],
        text: (p.city || "Bengaluru").split(",")[0],
      };
    if (/linkedin/.test(t)) return { text: p.linkedin_url || "" };
    return null;
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  /** Set a react-select search box without blurring it (blur closes the menu). */
  function typeQuery(el, value) {
    const desc = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
    desc.set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function normText(s) {
    return String(s || "").toLowerCase().replace(/[\u2013\u2014]/g, "-").replace(/\s+/g, " ").trim();
  }

  function escRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  /** Best option index for the first candidate that matches as a whole word; -1 if none. */
  function bestOption(texts, candidates) {
    for (const cand of candidates) {
      const c = normText(cand);
      if (!c) continue;
      let best = -1;
      let bestScore = 0;
      texts.forEach((raw, i) => {
        const o = normText(raw);
        let sc = 0;
        if (o === c) sc = 100;
        else if (new RegExp("^" + escRe(c) + "(?=[\\s,(/+-]|$)").test(o)) sc = 90 - o.length / 100;
        else if (new RegExp("(^|[^a-z0-9])" + escRe(c) + "([^a-z0-9]|$)").test(o)) sc = 70 - o.length / 100;
        if (sc > bestScore) {
          bestScore = sc;
          best = i;
        }
      });
      if (best >= 0) return best;
    }
    return -1;
  }

  function comboOptions(input) {
    const sel = input.id
      ? '[id^="react-select-' + CSS.escape(input.id) + '-option-"]'
      : "#" + CSS.escape(input.getAttribute("aria-controls") || "none") + ' [role="option"]';
    return Array.from(document.querySelectorAll(sel));
  }

  function comboHasValue(input) {
    const ctl = input.closest("[class*='control']");
    const shell = input.closest(".select-shell") || (ctl && ctl.parentElement);
    return !!(shell && shell.querySelector("[class*='single-value'], [class*='singleValue'], [class*='multi-value'], [class*='multiValue']"));
  }

  /** Poll until a candidate option appears or the (non-loading) list settles. */
  async function waitForOption(input, candidates, maxMs, settleMs) {
    const start = Date.now();
    let prev = "";
    for (;;) {
      const opts = comboOptions(input);
      const texts = opts.map((o) => (o.textContent || "").trim());
      const idx = bestOption(texts, candidates);
      if (idx >= 0) return { opts, idx };
      const sig = texts.join("|");
      if (opts.length && sig === prev) return { opts, idx: -1 };
      prev = sig;
      const elapsed = Date.now() - start;
      const loading = document.querySelector("[class*='menu-notice--loading'], [class*='loading-indicator']");
      if (elapsed > maxMs || (!opts.length && elapsed > settleMs && !loading)) return { opts, idx: -1 };
      await sleep(50);
    }
  }

  /** Ask selectBridge.js (page MAIN world) to pick via react-select itself. */
  function bridgeSelect(id, candidates) {
    return new Promise((resolve) => {
      const reqId = Math.random().toString(36).slice(2);
      const done = (res) => {
        window.removeEventListener("message", onMsg);
        clearTimeout(timer);
        resolve(res);
      };
      const onMsg = (ev) => {
        const d = ev.data;
        if (d && d.type === "AP_SELECT_RESULT" && d.reqId === reqId) done(d);
      };
      const timer = setTimeout(() => done({ error: "timeout" }), 8000);
      window.addEventListener("message", onMsg);
      window.postMessage({ type: "AP_SELECT", reqId, id, candidates }, "*");
    });
  }

  async function fillReactSelect(input, candidates) {
    if (comboHasValue(input)) return null;
    if (input.id) {
      const res = await bridgeSelect(input.id, candidates);
      if (!res.error) return res.label || null;
    }
    input.focus();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", bubbles: true }));
    let { opts, idx } = await waitForOption(input, candidates, 3000, 150);
    // Static lists are complete on open; only search-as-you-type lists need a query.
    if (idx < 0 && (opts.length === 0 || opts.length >= 50)) {
      for (const want of candidates.filter((c) => c && !/^(other|yes|no)$/i.test(c)).slice(0, 3)) {
        typeQuery(input, want);
        ({ opts, idx } = await waitForOption(input, candidates, 3000, 400));
        if (idx >= 0) break;
      }
    }
    if (idx < 0) {
      typeQuery(input, "");
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
      return null;
    }
    const hit = opts[idx];
    hit.click();
    if (/\[\]$/.test(input.id)) {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
    }
    return (hit.textContent || "").trim();
  }

  function checkLabel(text) {
    const re = new RegExp(text, "i");
    for (const lab of document.querySelectorAll("label")) {
      if (!re.test(lab.textContent || "")) continue;
      const input =
        lab.querySelector('input[type="checkbox"], input[type="radio"]') ||
        (lab.htmlFor && document.getElementById(lab.htmlFor));
      if (input) {
        input.checked = true;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        input.dispatchEvent(new Event("click", { bubbles: true }));
        return true;
      }
      lab.click();
      return true;
    }
    return false;
  }

  async function fillAll(profile) {
    const p = { ...defaultProfile(), ...(profile || {}) };
    const filled = [];

    // Office checkboxes first (Squarepoint)
    if (checkLabel(p.office || "Bangalore")) filled.push("office");

    const nodes = Array.from(
      document.querySelectorAll(
        'input:not([type=hidden]):not([type=file]), textarea, select, input.select__input, input[role="combobox"]'
      )
    ).filter((el) => {
      const s = window.getComputedStyle(el);
      return s.display !== "none" && s.visibility !== "hidden";
    });

    for (const el of nodes) {
      const t = blob(el);
      const ans = answerFor(t, p);
      if (!ans) continue;

      if (el.type === "checkbox" && (ans.check || ans.checkLabel)) {
        if (ans.checkLabel && !new RegExp(ans.checkLabel, "i").test(t + (el.value || ""))) {
          // handled via checkLabel above for offices
        }
        if (!el.checked && ans.check) {
          el.checked = true;
          el.dispatchEvent(new Event("change", { bubbles: true }));
          filled.push(t.slice(0, 40));
        }
        continue;
      }

      const isCombo =
        el.getAttribute("role") === "combobox" ||
        (el.className || "").includes("select__input") ||
        el.closest(".select-shell");

      if (el.tagName === "SELECT") {
        const hit = bestOption(
          Array.from(el.options).map((o) => o.text),
          ans.select || [ans.text].filter(Boolean)
        );
        if (hit >= 0) {
          el.selectedIndex = hit;
          el.dispatchEvent(new Event("change", { bubbles: true }));
          filled.push(t.slice(0, 40));
        }
        continue;
      }

      if (isCombo && (ans.select || ans.text)) {
        const cands = [...(ans.select || []), ans.text].filter(Boolean);
        const got = await fillReactSelect(el, cands);
        if (got) filled.push(t.slice(0, 40));
        continue;
      }

      if (el.type === "radio") continue;
      if (String(el.value || "").trim() && !/phone|email|first|last/i.test(t)) continue;
      const val = ans.text || (ans.select && ans.select[0]) || "";
      if (!val) continue;
      setNativeValue(el, val);
      filled.push(t.slice(0, 40));
    }

    // Privacy
    if (checkLabel("Privacy Notice") || checkLabel("I confirm that I have read")) {
      filled.push("privacy");
    }

    return filled;
  }

  window.ApplyPilotAutofill = { fillAll, defaultProfile, fillReactSelect };
})();
