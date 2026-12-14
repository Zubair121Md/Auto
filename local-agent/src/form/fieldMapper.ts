import type { ApplyPacket } from "../api/backendClient.js";
import type { DetectedField } from "./fieldDetector.js";

export type MappedValue = {
  field: DetectedField;
  key: string;
  value: string;
};

type Rule = { key: string; patterns: RegExp[]; from: (p: ApplyPacket) => string };

const RULES: Rule[] = [
  {
    key: "first_name",
    patterns: [/\bfirst[\s_-]*name\b/, /\bgiven[\s_-]*name\b/],
    from: (p) => (p.candidate.full_name || "").split(/\s+/)[0] || "",
  },
  {
    key: "last_name",
    patterns: [/\blast[\s_-]*name\b/, /\bfamily[\s_-]*name\b/, /\bsurname\b/],
    from: (p) => {
      const parts = (p.candidate.full_name || "").trim().split(/\s+/);
      return parts.length > 1 ? parts.slice(1).join(" ") : "";
    },
  },
  {
    key: "full_name",
    patterns: [/\bfull[\s_-]*name\b/, /\byour[\s_-]*name\b/, /^name\b/, /autocomplete.*name/],
    from: (p) => p.candidate.full_name,
  },
  {
    key: "email",
    patterns: [/\bemail\b/, /e-mail/, /autocomplete.*email/],
    from: (p) => p.candidate.email,
  },
  {
    key: "phone",
    patterns: [/\bphone\b/, /\bmobile\b/, /\btel\b/, /autocomplete.*tel/],
    from: (p) => p.candidate.phone || "",
  },
  {
    key: "country",
    patterns: [/^country\b/, /country[\s_-]*(of[\s_-]*residence|code)/, /(current|your)[\s_-]*country/],
    from: () => "India",
  },
  {
    key: "city",
    patterns: [/\bcity\b/, /\blocation\b/, /\bcurrent[\s_-]*city\b/],
    from: (p) => p.candidate.city || "",
  },
  {
    key: "linkedin",
    patterns: [/linkedin/],
    from: (p) => p.candidate.linkedin_url || "",
  },
  {
    key: "github",
    patterns: [/github/, /portfolio/, /\bwebsite\b/, /\burl\b/],
    from: (p) => p.candidate.github_url || "",
  },
  {
    key: "summary",
    patterns: [/cover[\s_-]*letter/, /\bsummary\b/, /about[\s_-]*you/, /why.*interested/],
    from: (p) => p.candidate.summary || "",
  },
  {
    key: "notice",
    patterns: [/notice[\s_-]*period/, /availability/, /when.*start/],
    from: (p) => p.candidate.notice_period || "",
  },
  {
    key: "expected_lpa",
    patterns: [/(expected|desired).*(?:ctc|salary|lpa|pay|compensation)/],
    from: (p) =>
      p.candidate.expected_lpa != null ? String(p.candidate.expected_lpa) : "",
  },
];

function blob(field: DetectedField): string {
  return [
    field.label,
    field.name,
    field.id,
    field.placeholder,
    field.autocomplete,
    field.type,
  ]
    .join(" ")
    .toLowerCase();
}

/** Map detected fields → candidate values (profile / resume hints). */
export function mapFieldsToValues(
  fields: DetectedField[],
  packet: ApplyPacket
): MappedValue[] {
  const usedKeys = new Set<string>();
  const out: MappedValue[] = [];

  for (const field of fields) {
    const isCountrySelect = field.tag === "select" && /country/i.test(`${field.label} ${field.name}`);
    if (field.value?.trim() && !isCountrySelect) continue; // don't overwrite user/site values
    if (field.type === "file" || field.type === "checkbox" || field.type === "radio") continue;

    const text = blob(field);
    for (const rule of RULES) {
      if (usedKeys.has(rule.key) && rule.key !== "summary") continue;
      // "Company name" or "Are you willing to relocate?" must not get your name/city
      if (
        /name|city/.test(rule.key) &&
        /company|employer|school|university|reference|\?/.test(field.label.toLowerCase())
      ) {
        continue;
      }
      if (!rule.patterns.some((re) => re.test(text))) continue;
      const value = (rule.from(packet) || "").trim();
      if (!value) continue;
      out.push({ field, key: rule.key, value });
      usedKeys.add(rule.key);
      break;
    }
  }
  return out;
}
