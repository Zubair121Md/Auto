/**
 * Instant DOM autofill for Greenhouse / ATS forms (no network for profile fields).
 * Shared by content script — window.ApplyPilotAutofill.fill from chrome.storage profile.
 */
(function () {
  if (window.ApplyPilotAutofill) return;

  const MONTHS = [
    "",
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];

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
  }

  function labelFor(el) {
    const id = el.getAttribute("id");
    if (id) {
      const lab = document.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (lab?.textContent) return lab.textContent.trim();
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

  function pickOption(select, candidates) {
    const opts = Array.from(select.options);
    for (const want of candidates) {
      const hit = opts.findIndex(
        (o) =>
          o.text.trim().toLowerCase() === want.toLowerCase() ||
          new RegExp(`^\\s*${want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(o.text)
      );
      if (hit >= 0) {
        select.selectedIndex = hit;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        return opts[hit].text;
      }
    }
    for (const want of candidates) {
      const hit = opts.findIndex((o) => o.text.toLowerCase().includes(want.toLowerCase()));
      if (hit >= 0) {
        select.selectedIndex = hit;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        return opts[hit].text;
      }
    }
    return null;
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
    };
  }

  function answerFor(t, p) {
    if (/privacy|data protection|i confirm that i have read|agree to the privacy/.test(t))
      return { check: true };
    if (/audio or video recording|recording is conducted/.test(t))
      return { select: ["Yes", "I understand", "Agree", "I agree"] };
    if (/preferred.*(office|location)|squarepoint office/.test(t))
      return { select: [p.office || "Bangalore", "Bengaluru"] };
    if (/region you are currently|currently located in/.test(t))
      return { select: [p.region || "Asia", "India", "South Asia", "APAC"] };
    if (/work sponsorship|require sponsorship|visa sponsorship/.test(t))
      return { select: ["No", "I do not", "Will not"] };
    if (/immigration status.*(singapore|hong kong)|singapore and hong kong/.test(t))
      return { select: ["Not applicable", "N/A", "NA", "None of the above", "Other"] };
    if (/employment pass|employed in singapore.*ep/.test(t))
      return { select: ["No", "N/A", "Not applicable"] };
    if (/government scholarship|serve the bond/.test(t)) return { text: "No" };
    if (/how did you hear|where did you hear/.test(t))
      return { select: ["LinkedIn", "Company website", "Internet", "Other"], text: "LinkedIn" };
    if (/years? (of )?experience|experience in related/.test(t))
      return {
        select: ["0-1", "0 – 1", "Less than 1", "0-2", "Entry", "Internship"],
        text: p.years_exp || "0-1",
      };
    if (/\bgpa\b|grade point|cgpa/.test(t)) return { text: p.gpa || "7.78/10" };
    if (/notice period|non[- ]compete/.test(t))
      return { text: p.notice_period || "Immediate / 0 weeks" };
    if (/target start date|earliest|when can you (start|join)/.test(t))
      return { text: "Immediate / ASAP" };
    if (/compensation expectation|expected (salary|ctc)|base and bonus/.test(t))
      return {
        text: p.expected_lpa
          ? `${p.expected_lpa} LPA base (flexible)`
          : "Open / market-aligned for Bangalore",
      };
    if (/another role you would like/.test(t))
      return { text: "N/A — applying to this role only." };
    if (/\bschool\b|\buniversity\b|\binstitution\b|\bcollege\b/.test(t))
      return { select: [p.school], text: p.school };
    if (/\bdegree\b/.test(t)) return { select: [p.degree, "Master", "M.Tech"], text: p.degree };
    if (/\bdiscipline\b|field of study|\bmajor\b/.test(t))
      return { select: [p.discipline, "Computer Science", "Computer"], text: p.discipline };
    if (/start date month|start month/.test(t))
      return { select: [p.start_month || "July", "Jul", "07", "7"] };
    if (/start date year|start year/.test(t))
      return { select: [String(p.start_year || "2020")], text: String(p.start_year || "2020") };
    if (/end date month|end month|graduation month/.test(t))
      return { select: [p.end_month || "May", "05", "5"] };
    if (/end date year|end year|graduation year/.test(t))
      return { select: [String(p.end_year || "2025")], text: String(p.end_year || "2025") };
    if (/first[\s_-]*name|given[\s_-]*name/.test(t))
      return { text: (p.full_name || "").split(/\s+/)[0] || "" };
    if (/last[\s_-]*name|family[\s_-]*name|surname/.test(t))
      return { text: (p.full_name || "").trim().split(/\s+/).slice(1).join(" ") };
    if (/\bemail\b/.test(t)) return { text: p.email || "" };
    if (/\bphone\b|\bmobile\b|\btel\b/.test(t)) return { text: p.phone || "" };
    if (/^country\b|country of residence/.test(t))
      return { select: ["India", "IN"], text: "India" };
    if (/\bcity\b|location \(city\)|current city|\blocation\b/.test(t) && !/office/.test(t))
      return { text: (p.city || "Bengaluru").split(",")[0] };
    if (/linkedin/.test(t)) return { text: p.linkedin_url || "" };
    if (/cover letter|summary|about yourself/.test(t)) return { text: p.summary || "" };
    return null;
  }

  function fillAll(profile) {
    const p = { ...defaultProfile(), ...(profile || {}) };
    const filled = [];
    const nodes = Array.from(
      document.querySelectorAll("input:not([type=hidden]), textarea, select")
    ).filter((el) => {
      const s = window.getComputedStyle(el);
      return s.display !== "none" && s.visibility !== "hidden";
    });

    for (const el of nodes) {
      const t = blob(el);
      const ans = answerFor(t, p);
      if (!ans) continue;

      if (el.type === "checkbox" && ans.check) {
        if (!el.checked) {
          el.checked = true;
          el.dispatchEvent(new Event("change", { bubbles: true }));
          el.dispatchEvent(new Event("click", { bubbles: true }));
          filled.push(t.slice(0, 40));
        }
        continue;
      }

      if (el.tagName === "SELECT") {
        if (el.value && el.selectedIndex > 0) continue;
        const got = ans.select ? pickOption(el, ans.select) : null;
        if (got) filled.push(t.slice(0, 40));
        else if (ans.text) {
          const g2 = pickOption(el, [ans.text]);
          if (g2) filled.push(t.slice(0, 40));
        }
        continue;
      }

      if (el.type === "file" || el.type === "radio") continue;
      if (String(el.value || "").trim()) continue;
      const val = ans.text || (ans.select && ans.select[0]) || "";
      if (!val) continue;
      setNativeValue(el, val);
      filled.push(t.slice(0, 40));
    }
    return filled;
  }

  window.ApplyPilotAutofill = { fillAll, defaultProfile, MONTHS };
})();
