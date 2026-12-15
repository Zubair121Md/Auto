(() => {
  // One UI per apply-form frame only — never mount on random websites.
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
        'input[name="first_name"], #first_name, input[type="email"], input[autocomplete="email"], #job_application, input[data-automation-id*="firstName" i], input[data-automation-id*="email" i]'
      ).length;
      return n > 0 || document.querySelectorAll("form input, form select, form textarea").length >= 4;
    } catch {
      return false;
    }
  }

  /** Only ATS / apply forms — never every random top-level site. */
  const shouldMount = () => isAts || hasFormSignals();

  if (!shouldMount()) {
    let tries = 0;
    const iv = setInterval(() => {
      tries += 1;
      if (shouldMount()) {
        clearInterval(iv);
        boot();
      } else if (tries > 24) clearInterval(iv);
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
          text: "Drag the header to move. Autofill fills profile fields; paste situational questions for Mac FM → cloud (local fallback if timeout).",
        },
      ],
      busy: false,
      pos: null,
    };

    const root = document.createElement("div");
    root.id = "ap-fm-root";
    // Isolate from host page layout — fixed overlay only, no document flow impact.
    root.setAttribute("data-ap-ui", "1");
    (document.documentElement || document.body).appendChild(root);

    const fab = document.createElement("button");
    fab.id = "ap-fm-fab";
    fab.type = "button";
    fab.textContent = "FM";
    fab.title = "ApplyPilot FM Assist (drag to move)";
    root.appendChild(fab);

    const panel = document.createElement("div");
    panel.id = "ap-fm-panel";
    panel.className = "ap-hidden";
    panel.innerHTML = `
      <div class="ap-fm-head" data-ap-drag="1">
        <strong data-ap-drag="1">FM Assist · drag me</strong>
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

    function applyPos() {
      if (!state.pos) return;
      const { left, top } = state.pos;
      const style = `left:${left}px;top:${top}px;right:auto;bottom:auto;`;
      panel.style.cssText = (panel.style.cssText || "").replace(/left:[^;]+;|top:[^;]+;|right:[^;]+;|bottom:[^;]+;/g, "") + style;
      fab.style.cssText = (fab.style.cssText || "").replace(/left:[^;]+;|top:[^;]+;|right:[^;]+;|bottom:[^;]+;/g, "") + style;
    }

    function render() {
      const showFab = state.alwaysOn && !state.open;
      fab.classList.toggle("ap-hidden", !showFab);
      panel.classList.toggle("ap-hidden", !state.open);
      alwaysBtn.textContent = state.alwaysOn ? "Always on ✓" : "Always on";
      applyPos();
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

    /** Drag panel (header) or FAB — does not touch host page layout. */
    function makeDraggable(handle, target) {
      let dragging = false;
      let sx = 0;
      let sy = 0;
      let ol = 0;
      let ot = 0;

      const onDown = (e) => {
        if (e.target.closest("button")) return;
        dragging = true;
        const rect = target.getBoundingClientRect();
        sx = e.clientX;
        sy = e.clientY;
        ol = rect.left;
        ot = rect.top;
        target.classList.add("ap-dragging");
        e.preventDefault();
      };
      const onMove = (e) => {
        if (!dragging) return;
        const left = Math.max(8, Math.min(window.innerWidth - 80, ol + (e.clientX - sx)));
        const top = Math.max(8, Math.min(window.innerHeight - 80, ot + (e.clientY - sy)));
        state.pos = { left, top };
        applyPos();
      };
      const onUp = () => {
        if (!dragging) return;
        dragging = false;
        target.classList.remove("ap-dragging");
        if (state.pos) chrome.storage.sync.set({ fmPos: state.pos });
      };

      handle.addEventListener("pointerdown", onDown);
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    }

    makeDraggable(panel.querySelector(".ap-fm-head"), panel);
    makeDraggable(fab, fab);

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
          text: "Autofilling profile fields…",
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
            : "No matching fields — open the Apply form, then Autofill again.",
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
        const via =
          res?.via === "mac"
            ? "via Mac FM"
            : res?.via === "local"
              ? "via local draft"
              : "via cloud";
        state.messages.push({
          role: "assistant",
          text: res?.answer || "(empty — try Sync Profile in the extension popup)",
          via,
        });
      } catch (err) {
        const msg = String(err?.message || err);
        state.messages.push({
          role: "system",
          text: /abort/i.test(msg)
            ? "Timed out talking to FM/cloud — try Send again (local draft usually still works)."
            : msg,
        });
      } finally {
        state.busy = false;
        render();
      }
    }

    fab.addEventListener("click", (e) => {
      // Ignore click that ends a drag
      if (e.detail === 0) return;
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
          text: "Drag the header to move. Tap Autofill or paste a question.",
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

    chrome.storage.sync.get(["alwaysOn", "autoFillOnAts", "fmPos"], (data) => {
      if (typeof data.alwaysOn === "boolean") state.alwaysOn = data.alwaysOn;
      if (data.fmPos?.left != null) state.pos = data.fmPos;
      render();
      // Only auto-fill when user explicitly enabled it in the popup.
      if (data.autoFillOnAts === true && (isAts || hasFormSignals())) {
        setTimeout(runAutofill, 1200);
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

    // Suppress unused-var lint for isTop in frames
    void isTop;
  }
})();
