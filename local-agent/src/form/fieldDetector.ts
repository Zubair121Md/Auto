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
 */
export async function detectFields(page: Page, limit = 40): Promise<DetectedField[]> {
  return page.evaluate((max) => {
    const nodes = Array.from(
      document.querySelectorAll("input:not([type=hidden]), textarea, select")
    ).filter((el) => {
      const style = window.getComputedStyle(el);
      return style.display !== "none" && style.visibility !== "hidden";
    });

    function labelFor(el: Element): string {
      const id = el.getAttribute("id");
      if (id) {
        const lab = document.querySelector(`label[for="${CSS.escape(id)}"]`);
        if (lab?.textContent) return lab.textContent.trim();
      }
      const parent = el.closest("label");
      if (parent?.textContent) return parent.textContent.trim();
      const aria = el.getAttribute("aria-label");
      if (aria) return aria.trim();
      const labelledBy = el.getAttribute("aria-labelledby");
      if (labelledBy) {
        return labelledBy
          .split(/\s+/)
          .map((lid) => document.getElementById(lid)?.textContent?.trim() || "")
          .filter(Boolean)
          .join(" ");
      }
      return "";
    }

    return nodes.slice(0, max).map((el, index) => {
      const input = el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const tag = el.tagName.toLowerCase() as "input" | "textarea" | "select";
      return {
        index,
        tag,
        type: (input as HTMLInputElement).type || tag,
        name: input.getAttribute("name") || "",
        id: input.id || "",
        placeholder: input.getAttribute("placeholder") || "",
        label: labelFor(el).replace(/\s+/g, " ").slice(0, 200),
        autocomplete: input.getAttribute("autocomplete") || "",
        required: input.required || input.getAttribute("aria-required") === "true",
        value: "value" in input ? String(input.value || "") : "",
      };
    });
  }, limit);
}
