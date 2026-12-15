/**
 * Instant local answers for common ATS / Greenhouse custom questions.
 * Prefer these over sequential cloud RAG (which caused multi-minute latency).
 */
import type { ApplyPacket } from "../api/backendClient.js";

export type Edu = {
  degree?: string;
  institution?: string;
  school?: string;
  discipline?: string;
  start_year?: number | string;
  end_year?: number | string;
  start_month?: number | string;
  end_month?: number | string;
  cgpa?: string;
  gpa?: string;
};

function eduFromPacket(packet: ApplyPacket): Edu {
  const list = (packet.candidate as { education?: Edu[] }).education;
  if (Array.isArray(list) && list[0]) return list[0];
  return {
    institution: "VIT Chennai",
    school: "VIT Chennai",
    degree: "Integrated M.Tech",
    discipline: "Computer Science and Engineering",
    start_year: 2020,
    end_year: 2025,
    start_month: 7,
    end_month: 5,
    cgpa: "7.78/10",
  };
}

function yearsExperience(packet: ApplyPacket): string {
  const exps = (packet.candidate as { experiences?: unknown[] }).experiences;
  if (Array.isArray(exps) && exps.length) {
    // Junior / 0–2 YOE product stance
    return "0-1";
  }
  return "0-1";
}

/** Map a field label/name blob → value, or null if no safe heuristic. */
export function heuristicAnswer(
  labelBlob: string,
  packet: ApplyPacket,
  options?: string[]
): string | null {
  const t = labelBlob.toLowerCase().replace(/\s+/g, " ").trim();
  if (!t) return null;

  const edu = eduFromPacket(packet);
  const c = packet.candidate;
  const pick = (candidates: string[]): string | null => {
    if (!options?.length) return candidates[0] || null;
    for (const want of candidates) {
      const hit = options.find((o) => new RegExp(want, "i").test(o));
      if (hit) return hit;
    }
    // fuzzy contains
    for (const want of candidates) {
      const hit = options.find((o) => o.toLowerCase().includes(want.toLowerCase()));
      if (hit) return hit;
    }
    return null;
  };

  // Never dump knowledge-base / profile prose into comments boxes
  if (
    /candidate comments|additional (comments|information|info)|anything else we should know|other comments/.test(
      t
    )
  ) {
    return "";
  }

  // Interest / skills alignment — local draft (avoids AbortError when FM/cloud time out)
  if (
    /why (are you|you'?re) interested|interest(ed)? in (this )?(opportunity|role|position)|skills you possess that align|align(ed)? (with|to) this role|why (do you want) this/.test(
      t
    )
  ) {
    const summary = (c.summary || "").trim();
    const city = c.city || "Bengaluru";
    const edu = eduFromPacket(packet);
    const base =
      summary ||
      `I recently completed ${edu.degree || "Integrated M.Tech"} in ${edu.discipline || "Computer Science"} at ${edu.institution || "VIT Chennai"}, based in ${city}.`;
    return (
      `${base} I'm interested in this opportunity because it matches my skills in Python, data analysis, and building practical software, and I want to grow in a strong product/engineering team. ` +
      `I bring solid fundamentals, quick learning, and a bias for clear, reliable work.`
    );
  }

  // Other free-text behavioral — those go to FM/RAG
  if (
    /tell me about|describe a (time|situation)|walk me through|why (do you|should)|star\b/.test(
      t
    )
  ) {
    return null;
  }

  if (/right to work|work authorization|legally (authorized|entitled) to work|which best describes your right/.test(t)) {
    return (
      pick([
        "I am a citizen",
        "Citizen",
        "Authorized to work",
        "I am authorized to work in this country",
        "No sponsorship required",
        "India",
        "Permanent resident",
        "I do not require sponsorship",
      ]) || "I am authorized to work without sponsorship"
    );
  }

  if (/referred by|employee.?s name|referral name/.test(t)) {
    return "";
  }

  if (/privacy|data protection|agree to the privacy|i confirm that i have read/.test(t)) {
    return "__CHECK__";
  }
  if (/audio or video recording|subject to (audio|video) recording|recording is conducted/.test(t)) {
    return pick(["Yes", "I understand", "Agree", "I agree", "Understood"]) || "Yes";
  }

  if (/work sponsorship|require sponsorship|visa sponsorship|immigration sponsorship/.test(t)) {
    return pick(["No", "I do not", "Will not require", "No sponsorship needed"]) || "No";
  }
  if (/preferred.*(office|location)|squarepoint office/.test(t)) {
    return pick(["Bangalore", "Bengaluru", "India"]) || "Bangalore";
  }
  if (/region you are currently located|current(ly)? located|where are you (based|located)/.test(t)) {
    return (
      pick(["Asia", "India", "South Asia", "APAC", "Asia Pacific", "India / South Asia"]) ||
      "Asia"
    );
  }
  if (/immigration status.*(singapore|hong kong)|singapore and hong kong applicants/.test(t)) {
    return (
      pick([
        "Not applicable",
        "N/A",
        "NA",
        "None of the above",
        "Does not apply",
        "I am not applying",
        "Other",
      ]) || "Not applicable"
    );
  }
  if (/employment pass|currently employed in singapore.*ep/.test(t)) {
    return pick(["No", "N/A", "Not applicable", "NA"]) || "No";
  }
  if (/government scholarship|serve the bond/.test(t)) {
    return "No";
  }
  if (/how did you hear|where did you hear|source of (this )?application|referral source/.test(t)) {
    return (
      pick([
        "LinkedIn",
        "Company website",
        "Career site",
        "Internet search",
        "Online job board",
        "Other",
      ]) || "LinkedIn"
    );
  }
  if (/years? (of )?experience|experience in related field|relevant experience/.test(t)) {
    return (
      pick([
        "0-1",
        "0 – 1",
        "Less than 1",
        "0-2",
        "1",
        "Entry",
        "Internship",
        "0 years",
        "<1",
      ]) || yearsExperience(packet)
    );
  }
  if (/\bgpa\b|grade point|cgpa/.test(t)) {
    return edu.cgpa || edu.gpa || "7.78/10";
  }
  if (/notice period|non[- ]compete|length of your notice/.test(t)) {
    const np = (c.notice_period || "").trim();
    return np || "Immediate / 0 weeks";
  }
  if (/target start date|earliest (start|available)|when can you (start|join)|available to (start|join)/.test(t)) {
    return "Immediate / ASAP";
  }
  if (/compensation expectation|expected (salary|ctc|pay|compensation)|base and bonus/.test(t)) {
    if (c.expected_lpa != null && String(c.expected_lpa).trim()) {
      return `${c.expected_lpa} LPA base (flexible)`;
    }
    return "Open / market-aligned for Bangalore";
  }
  if (/another role you would like|highlight your interest in/.test(t)) {
    return "N/A — applying to this role only.";
  }

  // Education block
  if (/^school\b|\bschool\*|university|institution|college/.test(t) && !/high school/.test(t)) {
    return edu.institution || edu.school || "VIT Chennai";
  }
  if (/\bdegree\b/.test(t) && !/agree|bachelor of laws/.test(t)) {
    return edu.degree || "Integrated M.Tech";
  }
  if (/\bdiscipline\b|field of study|major\b/.test(t)) {
    return edu.discipline || "Computer Science";
  }
  if (/start date month|start month/.test(t)) {
    const m = String(edu.start_month || "7");
    return (
      pick([
        "July",
        "Jul",
        "07",
        "7",
        monthName(Number(m)),
      ]) || monthName(Number(m))
    );
  }
  if (/start date year|start year/.test(t)) {
    return String(edu.start_year || "2020");
  }
  if (/end date month|end month|graduation month/.test(t)) {
    const m = String(edu.end_month || "5");
    return pick(["May", "05", "5", monthName(Number(m))]) || monthName(Number(m));
  }
  if (/end date year|end year|graduation year/.test(t)) {
    return String(edu.end_year || "2025");
  }

  if (/phone.*country|country.*code|dial[\s_-]*code/.test(t)) {
    return pick(["India", "+91", "IN (+91)", "India (+91)"]) || "India";
  }
  if (/^country\b|country of residence/.test(t)) {
    return pick(["India", "IN", "Republic of India"]) || "India";
  }
  if (/primary focus|research\/work|reinforcement learning|nlp|llm|computer vision/.test(t)) {
    return (
      pick([
        "Data Analytics",
        "Machine Learning",
        "Software Engineering",
        "Python",
        "NLP",
        "Other",
      ]) || "Data Analytics / Python / Applied ML"
    );
  }
  if (/publications|google scholar/.test(t)) {
    return "N/A — no peer-reviewed publications yet.";
  }
  if (/\bcity\b|location \(city\)|current city/.test(t)) {
    const city = (c.city || "Bengaluru").split(",")[0].trim();
    return city;
  }
  if (/linkedin/.test(t)) {
    return c.linkedin_url || null;
  }

  // Saved answers (instant, no network)
  const saved = packet.saved_answers || [];
  for (const s of saved) {
    const q = (s.question || "").toLowerCase();
    if (!q) continue;
    const overlap = q
      .split(/\W+/)
      .filter((w) => w.length > 3 && t.includes(w));
    if (overlap.length >= 3 || (q.length > 20 && t.includes(q.slice(0, 40)))) {
      return s.answer;
    }
  }

  return null;
}

/**
 * Preferred option texts (in priority order) for common choice questions —
 * matched whole-word against the real options, so phrasing can be partial.
 */
export function choiceCandidates(labelBlob: string): string[] | null {
  const t = labelBlob.toLowerCase().replace(/\s+/g, " ");
  if (/right to work|work rights|eligib\w* to work|authori[sz]ed to work|legally (authorized|entitled|eligible)/.test(t))
    return ["unrestricted work rights", "I am a citizen", "Citizen", "authorized to work", "do not require sponsorship", "Yes"];
  if (/work sponsorship|require sponsorship|visa sponsorship/.test(t)) return ["No", "I do not", "Will not require"];
  if (/(have you|did you) (ever |previously )?(worked|been employed) (at|for|with)|current or (former|previous) employee|previously employed (at|by)/.test(t))
    return ["I have not worked", "have not", "Never", "No"];
  if (/previously applied|applied (here|to us) before/.test(t)) return ["No"];
  if (/relative|family member/.test(t) && /work|employ/.test(t)) return ["No"];
  if (/sms|whatsapp|text message/.test(t)) return ["Yes"];
  if (/privacy|acknowledg|i confirm|consent|terms and conditions|i agree/.test(t))
    return ["Yes", "I acknowledge", "Acknowledge", "I agree", "I confirm", "I understand", "Accept"];
  if (/audio or video recording|recording is conducted/.test(t))
    return ["Yes", "I understand", "Agree", "Acknowledge", "Opt in", "Accept"];
  if (/\bgender\b|gender identity|sex\b/.test(t)) return ["Male", "Man", "M"];
  if (/\brace\b|ethnicity|ethnic background|racial/.test(t))
    return ["Asian", "Asian - Indian", "Indian", "South Asian", "Asian (Not Hispanic or Latino)"];
  if (/hispanic|latino/.test(t)) return ["No", "Not Hispanic or Latino"];
  if (/veteran/.test(t))
    return ["I am not a protected veteran", "I am not a veteran", "not a protected veteran", "No"];
  if (/disabilit/.test(t))
    return [
      "I don't wish to answer",
      "I do not want to answer",
      "I do not wish to answer",
      "Prefer not to say",
      "Decline to Answer",
      "No, I don't have a disability",
    ];
  if (/sexual orientation|transgender|lgbt/.test(t))
    return ["I don't wish to answer", "I do not wish to answer", "Prefer not to say", "Decline"];
  if (/18 years|age of 18|over 18/.test(t)) return ["Yes"];
  if (/willing to relocate|open to relocat|work from (the )?office|onsite|hybrid|in-office/.test(t)) return ["Yes"];
  if (/background (check|verification)/.test(t)) return ["Yes"];
  if (/non[- ]compete|restrictive covenant/.test(t)) return ["No"];
  // Workday My Information / Experience staples
  if (/country.*(phone|dial)|phone.*country|country code/.test(t)) return ["India", "+91", "IN"];
  if (/^country$|country\/?region|country of residence/.test(t)) return ["India"];
  if (/how did you hear|where did you hear|source \(/.test(t))
    return ["LinkedIn", "Internet Search", "Company Website", "Job Board", "Other"];
  if (/are you (at least )?18|over the age of 18/.test(t)) return ["Yes"];
  if (/require (visa )?sponsorship|will you (now|in the future) require sponsorship/.test(t))
    return ["No"];
  if (/authorized to work|legally authorized|eligib(le|ility) to work/.test(t)) return ["Yes"];
  return null;
}

function monthName(n: number): string {
  const names = [
    "",
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  return names[n] || String(n);
}

/** Match option text for a select given a desired value. */
export function matchSelectOption(options: string[], wanted: string): number {
  if (!wanted) return -1;
  const w = wanted.trim().toLowerCase();
  let idx = options.findIndex((o) => o.trim().toLowerCase() === w);
  if (idx >= 0) return idx;
  idx = options.findIndex((o) => new RegExp(`^\\s*${escapeRe(wanted)}\\b`, "i").test(o));
  if (idx >= 0) return idx;
  idx = options.findIndex((o) => o.toLowerCase().includes(w) || w.includes(o.toLowerCase().trim()));
  return idx;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
