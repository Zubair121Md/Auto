(() => {
  // One UI per frame that looks like an apply form (Greenhouse iframes included)
  if (window.__apFmAssist) return;
  window.__apFmAssist = true;

  const isTop = window === window.top;
  const href = location.href;
  const isAts =
    /greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|smartrecruiters\.com|icims\.com|grnh\.se/i.test(
      href
    ) ||
    /[?&]gh_jid=/i.test(href) ||
    /\/embed\/job_app/i.test(href);

  function hasFormSignals() {
    try {
      const n = document.querySelectorAll(
        'input[name="first_name"], #first_name, input[type="email"], input[autocomplete="email"], #job_application'
      ).length;
      return n > 0 || document.querySelectorAll("form input, form select, form textarea").length >= 4;
    } catch {
      return false;
    }
  }

  // Skip empty parent frames — show on ATS / form frames and always on top if Always on
  const shouldMount = () => {
    if (isAts || hasFormSignals()) return true;
    if (isTop) return true;
    return false;
  };

  if (!shouldMount()) {
    // Form may load late (React) — retry briefly
    let tries = 0;
    const iv = setInterval(() => {
      tries += 1;
      if (shouldMount()) {
        clearInterval(iv);
        boot();
      } else if (tries > 20) clearInterval(iv);
    }, 500);
    return;
  }

  boot();

  function boot() {
    if (document.getElementById("ap-fm-root")) return;

    const PRESETS = [
      "Why do you want this role?",
      "Tell me about yourself",
      "Why should we hire you?",
      "Walk me through a project you're proud of",
      "How do you handle tight deadlines?",
    ];

    const state = {
      open: false,
      alwaysOn: true,
      messages: [
        {
          role: "system",
          text: "Chat or tap Autofill — profile fields fill locally in seconds. Situational Qs use Mac FM then cloud.",
        },
      ],
      busy: false,
    };

    const root = document.createElement("div");
    root.id = "ap-fm-root";
    (document.documentElement || document.body).appendChild(root);

    const fab = document.createElement("button");
    fab.id = "ap-fm-fab";
    fab.type = "button";
    fab.textContent = "FM";
    fab.title = "ApplyPilot FM Assist";
    root.appendChild(fab);

    const panel = document.createElement("div");
    panel.id = "ap-fm-panel";
    panel.className = "ap-hidden";
    panel.innerHTML = `
      <div class="ap-fm-head">
        <strong>FM Assist</strong>
        <div>
          <button type="button" data-act="autofill">Autofill</button>
          <button type="button" data-act="toggle-always">Always on</button>
          <button type="button" data-act="close">Close</button>
        </div>
      </div>
      <div class="ap-fm-chips"></div>
      <div class="ap-fm-log"></div>
      <div class="ap-fm-foot">
        <textarea data-act="input" placeholder="Paste a form question…"></textarea>
        <div class="ap-fm-actions">
          <button type="button" class="primary" data-act="send">Send</button>
          <button type="button" data-act="copy">Copy last</button>
          <button type="button" data-act="clear">Clear</button>
        </div>
      </div>
    `;
    root.appendChild(panel);

    const chips = panel.querySelector(".ap-fm-chips");
    const log = panel.querySelector(".ap-fm-log");
    const input = panel.querySelector('[data-act="input"]');
    const alwaysBtn = panel.querySelector('[data-act="toggle-always"]');

    PRESETS.forEach((p) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = p;
      b.addEventListener("click", () => {
        input.value = p;
        send();
      });
      chips.appendChild(b);
    });

    function render() {
      const showFab = state.alwaysOn && !state.open;
      fab.classList.toggle("ap-hidden", !showFab);
      panel.classList.toggle("ap-hidden", !state.open);
      alwaysBtn.textContent = state.alwaysOn ? "Always on ✓" : "Always on";
      log.innerHTML = "";
      state.messages.forEach((m) => {
        const div = document.createElement("div");
        div.className = `ap-fm-bubble ${m.role}`;
        div.textContent = m.text;
        if (m.via) {
          const meta = document.createElement("div");
          meta.className = "ap-fm-meta";
          meta.textContent = m.via;
          div.appendChild(meta);
        }
        log.appendChild(div);
      });
      log.scrollTop = log.scrollHeight;
    }

    function lastAssistant() {
      for (let i = state.messages.length - 1; i >= 0; i--) {
        if (state.messages[i].role === "assistant") return state.messages[i].text;
      }
      return "";
    }

    function runAutofill() {
      chrome.storage.sync.get(["profile"], async (data) => {
        state.messages.push({
          role: "system",
          text: "Autofilling (opens each Greenhouse dropdown, types, clicks option)…",
        });
        state.open = true;
        render();
        let filled = [];
        try {
          if (window.ApplyPilotAutofill?.fillAll) {
            filled = await window.ApplyPilotAutofill.fillAll(data.profile || {});
          }
        } catch (err) {
          state.messages.push({
            role: "system",
            text: `Autofill error: ${String(err?.message || err)}`,
          });
          render();
          return;
        }
        state.messages.push({
          role: "system",
          text: filled.length
            ? `Autofilled ${filled.length} field(s). Review remaining requireds + resume.`
            : "No matching fields — open the Apply form, then Autofill again (must run inside the Greenhouse iframe).",
        });
        render();
      });
    }

    async function send() {
      const question = (input.value || "").trim();
      if (!question || state.busy) return;
      state.busy = true;
      state.messages.push({ role: "user", text: question });
      input.value = "";
      render();

      try {
        const res = await chrome.runtime.sendMessage({
          type: "fm-suggest",
          question,
          context: `${document.title}\n${location.href}`,
        });
        if (res?.error) throw new Error(res.error);
        state.messages.push({
          role: "assistant",
          text: res?.answer || "(empty)",
          via: res?.via === "mac" ? "via Mac FM" : "via cloud",
        });
      } catch (err) {
        state.messages.push({
          role: "system",
          text: String(err?.message || err),
        });
      } finally {
        state.busy = false;
        render();
      }
    }

    fab.addEventListener("click", () => {
      state.open = true;
      render();
    });
    panel.querySelector('[data-act="close"]').addEventListener("click", () => {
      state.open = false;
      render();
    });
    alwaysBtn.addEventListener("click", () => {
      state.alwaysOn = !state.alwaysOn;
      chrome.storage.sync.set({ alwaysOn: state.alwaysOn });
      if (!state.alwaysOn) state.open = false;
      render();
    });
    panel.querySelector('[data-act="autofill"]').addEventListener("click", runAutofill);
    panel.querySelector('[data-act="send"]').addEventListener("click", send);
    panel.querySelector('[data-act="copy"]').addEventListener("click", async () => {
      const text = lastAssistant();
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        /* ignore */
      }
    });
    panel.querySelector('[data-act="clear"]').addEventListener("click", () => {
      state.messages = [
        {
          role: "system",
          text: "Chat or tap Autofill — profile fields fill locally in seconds.",
        },
      ];
      render();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        send();
      }
    });

    chrome.storage.sync.get(["alwaysOn", "autoFillOnAts"], (data) => {
      if (typeof data.alwaysOn === "boolean") state.alwaysOn = data.alwaysOn;
      render();
      if (data.autoFillOnAts !== false && (isAts || hasFormSignals())) {
        // Auto-run once form is present
        setTimeout(runAutofill, 800);
      }
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync" || !changes.alwaysOn) return;
      state.alwaysOn = !!changes.alwaysOn.newValue;
      if (!state.alwaysOn) state.open = false;
      render();
    });

    chrome.runtime.onMessage.addListener((msg) => {
      if (msg?.type === "ap-force-show") {
        state.alwaysOn = true;
        state.open = true;
        render();
      }
      if (msg?.type === "ap-run-autofill") runAutofill();
    });
  }
})();
