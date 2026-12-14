import type { ApplyPacket } from "../api/backendClient.js";
import type { DetectedField } from "./fieldDetector.js";
import { heuristicAnswer } from "./smartAnswers.js";

export type MappedValue = {
  field: DetectedField;
  key: string;
  value: string;
};

type Rule = { key: string; patterns: RegExp[]; from: (p: ApplyPacket) => string };

function edu(p: ApplyPacket) {
  return (p.candidate.education && p.candidate.education[0]) || null;
}

/** Strip +91 / spaces so phone fields don't become "too long". */
export function indiaLocalPhone(raw: string): string {
  let d = String(raw || "").replace(/[^\d+]/g, "");
  if (d.startsWith("+91")) d = d.slice(3);
  else if (d.startsWith("91") && d.length > 10) d = d.slice(2);
  d = d.replace(/\D/g, "");
  if (d.length > 10) d = d.slice(-10);
  return d;
}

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
    // National number only — Greenhouse has a separate country dial select
    from: (p) => indiaLocalPhone(p.candidate.phone || ""),
  },
  {
    key: "phone_country",
    patterns: [/phone.*country|country.*code|dial[\s_-]*code/],
    from: () => "India",
  },
  {
    key: "country",
    patterns: [/^country\b/, /country[\s_-]*of[\s_-]*residence/, /(current|your)[\s_-]*country/],
    from: () => "India",
  },
  {
    key: "city",
    patterns: [/\bcity\b/, /location\s*\(city\)/, /\bcurrent[\s_-]*city\b/, /\bcurrent[\s_-]*location\b/],
    from: (p) => p.candidate.city || "Bengaluru",
  },
  {
    key: "linkedin",
    patterns: [/linkedin/],
    from: (p) => p.candidate.linkedin_url || "",
  },
  {
    key: "github",
    patterns: [/github/, /portfolio/, /\bwebsite\b/],
    from: (p) => p.candidate.github_url || "",
  },
  {
    key: "summary",
    patterns: [/cover[\s_-]*letter/, /\bsummary\b/, /about[\s_-]*you/],
    from: (p) => p.candidate.summary || "",
  },
  {
    key: "school",
    patterns: [/\bschool\b/, /\buniversity\b/, /\binstitution\b/, /\bcollege\b/],
    from: (p) => edu(p)?.institution || edu(p)?.school || "VIT Chennai",
  },
  {
    key: "degree",
    patterns: [/\bdegree\b/],
    from: (p) => edu(p)?.degree || "Integrated M.Tech",
  },
  {
    key: "discipline",
    patterns: [/\bdiscipline\b/, /field of study/, /\bmajor\b/],
    from: (p) => edu(p)?.discipline || "Computer Science",
  },
  {
    key: "gpa",
    patterns: [/\bgpa\b/, /grade point/, /\bcgpa\b/],
    from: (p) => edu(p)?.cgpa || edu(p)?.gpa || "7.78/10",
  },
  {
    key: "years_exp",
    patterns: [/years? (of )?experience/, /experience in related/],
    from: () => "0-1",
  },
  {
    key: "notice",
    patterns: [/notice[\s_-]*period/, /non[- ]compete/, /availability/],
    from: (p) => p.candidate.notice_period || "Immediate / 0 weeks",
  },
  {
    key: "start_date",
    patterns: [/target start/, /earliest (start|available)/, /when can you (start|join)/],
    from: () => "Immediate / ASAP",
  },
  {
    key: "expected_lpa",
    patterns: [/(expected|desired|compensation).*(?:ctc|salary|lpa|pay|bonus)/],
    from: (p) =>
      p.candidate.expected_lpa != null
        ? `${p.candidate.expected_lpa} LPA base (flexible)`
        : "Open / market-aligned for Bangalore",
  },
  {
    key: "office",
    patterns: [/preferred.*(office|location)/, /squarepoint office/],
    from: () => "Bangalore",
  },
  {
    key: "region",
    patterns: [/region you are currently/, /currently located in/],
    from: () => "Asia",
  },
  {
    key: "sponsorship",
    patterns: [/work sponsorship/, /require sponsorship/, /visa sponsorship/],
    from: () => "No",
  },
  {
    key: "hear_about",
    patterns: [/how did you hear/, /where did you hear/],
    from: () => "LinkedIn",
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
    if (field.value?.trim() && !isCountrySelect) continue;
    if (field.type === "file") continue;
    // checkboxes/radios handled in fill layer via heuristics

    const text = blob(field);
    let matched = false;
    for (const rule of RULES) {
      if (usedKeys.has(rule.key) && rule.key !== "summary") continue;
      if (
        /name|city/.test(rule.key) &&
        /company|employer|school|university|reference|\?/.test(field.label.toLowerCase()) &&
        rule.key !== "school"
      ) {
        continue;
      }
      if (!rule.patterns.some((re) => re.test(text))) continue;
      const value = (rule.from(packet) || "").trim();
      if (!value) continue;
      out.push({ field, key: rule.key, value });
      usedKeys.add(rule.key);
      matched = true;
      break;
    }

    if (!matched) {
      const h = heuristicAnswer(`${field.label} ${field.name} ${field.placeholder}`, packet);
      if (h && h !== "__CHECK__") {
        out.push({ field, key: `heuristic:${field.label.slice(0, 40)}`, value: h });
      } else if (h === "__CHECK__") {
        out.push({ field, key: "privacy_check", value: "__CHECK__" });
      }
    }
  }
  return out;
}
