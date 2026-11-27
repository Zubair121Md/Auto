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
 * Scan visible form controls and resolve associated labels.
 * Must be a string IIFE — passing a Function lets tsx inject `__name` into the page VM.
 */
export async function detectFields(page: Page, limit = 40): Promise<DetectedField[]> {
  const max = Math.max(1, Math.min(200, Number(limit) || 40));
  const expression = `(() => {
    const max = ${max};
    const nodes = Array.from(
      document.querySelectorAll("input:not([type=hidden]), textarea, select")
    ).filter((el) => {
      const style = window.getComputedStyle(el);
      return style.display !== "none" && style.visibility !== "hidden";
    });

    const labelFor = (el) => {
      const id = el.getAttribute("id");
      if (id) {
        const lab = document.querySelector('label[for="' + CSS.escape(id) + '"]');
        if (lab && lab.textContent) return lab.textContent.trim();
      }
      const parent = el.closest("label");
      if (parent && parent.textContent) return parent.textContent.trim();
      const aria = el.getAttribute("aria-label");
      if (aria) return aria.trim();
      const labelledBy = el.getAttribute("aria-labelledby");
      if (labelledBy) {
        return labelledBy
          .split(/\\s+/)
          .map((lid) => {
            const node = document.getElementById(lid);
            return (node && node.textContent ? node.textContent.trim() : "") || "";
          })
          .filter(Boolean)
          .join(" ");
      }
      return "";
    };

    return nodes.slice(0, max).map((el, index) => {
      const tag = el.tagName.toLowerCase();
      return {
        index,
        tag,
        type: el.type || tag,
        name: el.getAttribute("name") || "",
        id: el.id || "",
        placeholder: el.getAttribute("placeholder") || "",
        label: labelFor(el).replace(/\\s+/g, " ").slice(0, 200),
        autocomplete: el.getAttribute("autocomplete") || "",
        required: !!(el.required || el.getAttribute("aria-required") === "true"),
        value: "value" in el ? String(el.value || "") : "",
      };
    });
  })()`;

  return page.evaluate(expression) as Promise<DetectedField[]>;
}
