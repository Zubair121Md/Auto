/**
 * Runs in the page's MAIN world. Greenhouse's react-select ignores untrusted (script)
 * key/mouse events, so the isolated content script asks this bridge to pick options
 * through the component itself: static options, async loadOptions, or search-on-type.
 */
(function () {
  if (window.__apSelectBridge) return;
  window.__apSelectBridge = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || "").toLowerCase().replace(/[\u2013\u2014]/g, "-").replace(/\s+/g, " ").trim();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  function bestOption(labels, candidates) {
    for (const cand of candidates) {
      const c = norm(cand);
      if (!c) continue;
      let best = -1;
      let bestScore = 0;
      labels.forEach((raw, i) => {
        const o = norm(raw);
        let sc = 0;
        if (o === c) sc = 100;
        else if (new RegExp("^" + esc(c) + "(?=[\\s,(/+-]|$)").test(o)) sc = 90 - o.length / 100;
        else if (new RegExp("(^|[^a-z0-9])" + esc(c) + "([^a-z0-9]|$)").test(o)) sc = 70 - o.length / 100;
        if (sc > bestScore) {
          bestScore = sc;
          best = i;
        }
      });
      if (best >= 0) return best;
    }
    return -1;
  }

  function fiberOf(el) {
    const key = Object.keys(el).find((k) => k.startsWith("__reactFiber"));
    return key ? el[key] : null;
  }

  function selectInstance(el) {
    for (let f = fiberOf(el); f; f = f.return) {
      if (f.stateNode && typeof f.stateNode.selectOption === "function") return f.stateNode;
    }
    return null;
  }

  function loaderOf(el) {
    for (let f = fiberOf(el); f; f = f.return) {
      const lo = f.memoizedProps && f.memoizedProps.loadOptions;
      if (typeof lo === "function") return lo;
    }
    return null;
  }

  const labelOf = (inst, o) => (inst.props.getOptionLabel ? inst.props.getOptionLabel(o) : o.label) || "";
  const queries = (cands) => cands.filter((c) => c && !/^(yes|no)$/i.test(c)).slice(0, 3);

  async function pick(el, all) {
    // "Other" is a last resort: only after the real answers were searched for.
    const candidates = all.filter((c) => !/^other$/i.test(c));
    const res = await pickFrom(el, candidates);
    if (res.label || res.error || candidates.length === all.length) return res;
    return pickFrom(el, ["Other"]);
  }

  async function pickFrom(el, candidates) {
    let inst = selectInstance(el);
    if (!inst) return { error: "no-instance" };
    const tryPick = (opts) => {
      const idx = bestOption(opts.map((o) => labelOf(inst, o)), candidates);
      if (idx < 0) return null;
      inst.selectOption(opts[idx]);
      return labelOf(inst, opts[idx]);
    };

    const staticOpts = inst.props.options || [];
    if (staticOpts.length) return { label: tryPick(staticOpts) };

    const loader = loaderOf(el);
    for (const q of loader ? ["", ...queries(candidates)] : queries(candidates)) {
      let opts = [];
      if (loader) {
        const res = await loader(q, [], { page: 1 }).catch(() => null);
        opts = (res && res.options) || [];
      } else {
        inst.props.onInputChange(q, { action: "input-change", prevInputValue: "" });
        for (let i = 0; i < 60; i++) {
          await sleep(50);
          inst = selectInstance(el) || inst;
          opts = inst.props.options || [];
          if (opts.length && !inst.props.isLoading) break;
        }
      }
      const label = tryPick(opts);
      if (label) return { label };
    }
    return { label: null };
  }

  window.addEventListener("message", async (ev) => {
    const d = ev.data;
    if (ev.source !== window || !d || d.type !== "AP_SELECT") return;
    const el = document.getElementById(d.id);
    const res = el ? await pick(el, d.candidates || []).catch((e) => ({ error: String(e) })) : { error: "no-element" };
    window.postMessage({ type: "AP_SELECT_RESULT", reqId: d.reqId, ...res }, "*");
  });
})();
