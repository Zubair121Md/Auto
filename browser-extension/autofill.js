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
    if (/privacy|data protection|i confirm that i have read/.test(t)) return { check: true };
    if (/audio or video recording|recording is conducted/.test(t))
      return { select: ["Yes", "I understand", "Agree"] };
    if (/preferred.*(office|location)|squarepoint office/.test(t))
      return { select: [p.office || "Bangalore", "Bengaluru"], checkLabel: p.office || "Bangalore" };
    if (/region you are currently|currently located in/.test(t))
      return { select: [p.region || "Asia", "India", "South Asia", "APAC"] };
    if (/work sponsorship|require sponsorship/.test(t))
      return { select: ["No", "I do not", "Will not"] };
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
      return { select: [p.school, "VIT", "Vellore"], text: p.school };
    if (/\bdegree\b/.test(t))
      return { select: [p.degree, "Master", "M.Tech"], text: p.degree };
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

  async function fillReactSelect(input, candidates) {
    const shell =
      input.closest(".select-shell") ||
      input.closest("[class*='-control']") ||
      input.parentElement;
    (shell || input).dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    (shell || input).click();
    input.focus();
    await sleep(200);

    const tryClickOption = () => {
      const opts = [
        ...document.querySelectorAll(
          '[role="option"], [id*="-option-"], [class*="select__option"]'
        ),
      ].filter((el) => el.offsetParent !== null);
      for (const want of candidates) {
        const w = want.toLowerCase();
        const hit = opts.find((o) => {
          const t = (o.textContent || "").trim().toLowerCase();
          return t === w || t.startsWith(w) || t.includes(w);
        });
        if (hit) {
          hit.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
          hit.click();
          return (hit.textContent || "").trim();
        }
      }
      return null;
    };

    let got = tryClickOption();
    if (got) return got;

    for (const want of candidates) {
      const typeVal = want.split(",")[0].trim();
      setNativeValue(input, "");
      input.focus();
      for (const ch of typeVal) {
        input.dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true }));
        setNativeValue(input, (input.value || "") + ch);
        input.dispatchEvent(new KeyboardEvent("keyup", { key: ch, bubbles: true }));
      }
      await sleep(400);
      got = tryClickOption();
      if (got) return got;
      const first = document.querySelector('[role="option"]');
      if (first && first.offsetParent !== null) {
        first.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        first.click();
        return (first.textContent || "").trim();
      }
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true })
      );
      await sleep(150);
    }
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return null;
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
        const opts = Array.from(el.options);
        for (const want of ans.select || [ans.text].filter(Boolean)) {
          const hit = opts.findIndex((o) =>
            o.text.toLowerCase().includes(String(want).toLowerCase())
          );
          if (hit >= 0) {
            el.selectedIndex = hit;
            el.dispatchEvent(new Event("change", { bubbles: true }));
            filled.push(t.slice(0, 40));
            break;
          }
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
