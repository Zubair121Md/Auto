import type { Page } from "playwright";

export type DetectedField = {
  index: number;
  tag: "input" | "textarea" | "select";
  type: string;
  name: string;
  id: string;
  placeholder: string;
  label: string;
  autocomplete: string;
  required: boolean;
  value: string;
};

/**
 * Scan visible form controls.
 * Uses ONLY a string expression — never a TS/JS function object —
 * so tsx cannot inject `__name` into the page VM.
 */
export async function detectFields(page: Page, limit = 40): Promise<DetectedField[]> {
  if (page.isClosed()) return [];
  const max = Math.max(1, Math.min(200, Number(limit) || 40));

  // Entire script is one string. Do not pass a Function / arrow to page.evaluate.
  const expression = `(() => {
    var max = ${max};
    var nodes = Array.from(
      document.querySelectorAll("input:not([type=hidden]), textarea, select")
    ).filter(function (el) {
      var style = window.getComputedStyle(el);
      return style.display !== "none" && style.visibility !== "hidden";
    });

    function labelFor(el) {
      var id = el.getAttribute("id");
      if (id) {
        var lab = document.querySelector('label[for="' + CSS.escape(id) + '"]');
        if (lab && lab.textContent) return lab.textContent.trim();
      }
      var parent = el.closest("label");
      if (parent && parent.textContent) return parent.textContent.trim();
      var aria = el.getAttribute("aria-label");
      if (aria) return aria.trim();
      var labelledBy = el.getAttribute("aria-labelledby");
      if (labelledBy) {
        return labelledBy
          .split(/\\s+/)
          .map(function (lid) {
            var node = document.getElementById(lid);
            return (node && node.textContent ? node.textContent.trim() : "") || "";
          })
          .filter(Boolean)
          .join(" ");
      }
      return "";
    }

    return nodes.slice(0, max).map(function (el, index) {
      var tag = el.tagName.toLowerCase();
      var role = el.getAttribute("role") || "";
      var cls = el.getAttribute("class") || "";
      // Greenhouse react-select looks like a text input but is a combobox
      if (role === "combobox" || cls.indexOf("select__input") >= 0) {
        tag = "select";
      }
      var shown = "";
      try {
        var shell = el.closest && el.closest(".select-shell");
        var single = shell && shell.querySelector(".select__single-value");
        if (single && single.textContent) shown = single.textContent.trim();
      } catch (e) {}
      return {
        index: index,
        tag: tag,
        type: el.type || tag,
        name: el.getAttribute("name") || "",
        id: el.id || "",
        placeholder: el.getAttribute("placeholder") || "",
        label: labelFor(el).replace(/\\s+/g, " ").slice(0, 200),
        autocomplete: el.getAttribute("autocomplete") || "",
        required: !!(el.required || el.getAttribute("aria-required") === "true"),
        value: shown || ("value" in el ? String(el.value || "") : "")
      };
    });
  })()`;

  try {
    return (await page.evaluate(expression)) as DetectedField[];
  } catch (err) {
    console.warn("[detectFields] evaluate failed:", String(err).slice(0, 120));
    return [];
  }
}
