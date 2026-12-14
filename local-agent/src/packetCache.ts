/**
 * Local copy of the candidate part of the apply packet so Help fill can open Chrome
 * without waiting on Render (which can take minutes when cold).
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { AgentTask, ApplyPacket } from "./api/backendClient.js";

const FILE = path.resolve(process.cwd(), "data/packet-cache.json");
const BASE = (process.env.BACKEND_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

type Cached = Pick<ApplyPacket, "candidate" | "resume" | "saved_answers">;

export type DirectJob = {
  id?: string;
  title?: string;
  company?: string;
  canonical_url: string;
  location?: string;
  description_text?: string;
};

export async function loadCachedPacket(): Promise<ApplyPacket | null> {
  try {
    const c = JSON.parse(await fs.readFile(FILE, "utf8")) as Cached;
    if (!c.candidate?.full_name) return null;
    return { application_id: "", status: "direct", job: {}, ...c, saved_answers: c.saved_answers || [] };
  } catch {
    return null;
  }
}

export async function saveCachedPacket(p: ApplyPacket): Promise<void> {
  if (!p?.candidate?.full_name) return;
  const c: Cached = { candidate: p.candidate, resume: p.resume, saved_answers: p.saved_answers || [] };
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(c, null, 2));
}

/** Background refresh from the newest assist task payload on the backend. */
export async function refreshPacketCache(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/api/v1/agent/tasks`, { signal: AbortSignal.timeout(300_000) });
    if (!res.ok) return false;
    const tasks = (await res.json()) as AgentTask[];
    const t = tasks.find((x) => x.task_type === "assist_apply" && x.payload_json?.candidate?.full_name);
    if (!t) return false;
    await saveCachedPacket(t.payload_json);
    return true;
  } catch {
    return false;
  }
}

export async function directPacket(job: DirectJob): Promise<ApplyPacket | null> {
  const base = await loadCachedPacket();
  if (!base) return null;
  return {
    ...base,
    job: {
      title: job.title,
      company: job.company,
      canonical_url: job.canonical_url,
      location: job.location,
      description_text: job.description_text,
    },
  };
}
