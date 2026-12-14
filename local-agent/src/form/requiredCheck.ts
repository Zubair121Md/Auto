import type { Page } from "playwright";

/** Labels of required fields that are still empty. String expression avoids tsx __name. */
export async function missingRequired(page: Page): Promise<string[]> {
  const expression = `(() => {
    var out = [];
    document.querySelectorAll("input:not([type=hidden]), textarea, select").forEach(function (el) {
      if (/requiredInput|iti__search/.test(el.className || "")) return;
      var lab = (el.labels && el.labels[0]) || null;
      var group = el.closest("fieldset");
      var legend = group && group.querySelector("legend");
      var choice = el.type === "radio" || el.type === "checkbox";
      var text = ((choice && legend ? legend.textContent : lab && lab.textContent) ||
        el.getAttribute("aria-label") || el.name || el.id || "unlabelled field").replace(/\\s+/g, " ").trim();
      var required = el.required || el.getAttribute("aria-required") === "true" || text.indexOf("*") >= 0;
      if (!required) return;
      var empty;
      if (choice) {
        var peers = el.name ? document.getElementsByName(el.name) : [el];
        empty = !Array.prototype.some.call(peers, function (p) { return p.checked; });
      } else if (el.type === "file") {
        empty = !el.files || el.files.length === 0;
      } else if (el.getAttribute("role") === "combobox") {
        var ctl = el.closest('[class*="control"]');
        var box = el.closest(".select-shell") || (ctl && ctl.parentElement);
        empty = !(box && box.querySelector('[class*="singleValue"], [class*="single-value"], [class*="multiValue"], [class*="multi-value"]'));
      } else {
        empty = !String(el.value || "").trim();
      }
      if (empty && out.indexOf(text.slice(0, 80)) < 0) out.push(text.slice(0, 80));
    });
    return out;
  })()`;
  try {
    return (await page.evaluate(expression)) as string[];
  } catch {
    return ["could not check the form"];
  }
}
