import { ashbyAdapter } from "./ashby.js";
import { genericAdapter } from "./generic.js";
import { greenhouseAdapter } from "./greenhouse.js";
import { leverAdapter } from "./lever.js";
import { smartrecruitersAdapter } from "./smartrecruiters.js";
import type { AtsAdapter, AtsKind } from "./types.js";
import { workdayAdapter } from "./workday.js";

const ADAPTERS: AtsAdapter[] = [
  greenhouseAdapter,
  leverAdapter,
  ashbyAdapter,
  workdayAdapter,
  smartrecruitersAdapter,
  genericAdapter,
];

export function detectAts(url: string): AtsKind {
  for (const a of ADAPTERS) {
    if (a.kind !== "generic" && a.match(url)) return a.kind;
  }
  return "generic";
}

export function getAdapter(url: string): AtsAdapter {
  // Stripe careers often embed Greenhouse (gh_jid=…)
  if (/stripe\.com/i.test(url) && /gh_jid=\d+/i.test(url)) {
    return greenhouseAdapter;
  }
  for (const a of ADAPTERS) {
    if (a.kind !== "generic" && a.match(url)) return a;
  }
  return genericAdapter;
}

export { ADAPTERS };
export type { AtsAdapter, AtsKind, FillResult } from "./types.js";
