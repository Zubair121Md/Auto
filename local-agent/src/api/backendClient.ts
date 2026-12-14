const BASE = (process.env.BACKEND_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${res.status} ${path}: ${text}`);
  }
  if (res.status === 204) return undefined as T;
  const body = await res.text();
  if (!body || body === "null") return null as T;
  return JSON.parse(body) as T;
}

export type ApplyPacket = {
  application_id: string;
  status: string;
  job: {
    title?: string;
    company?: string;
    canonical_url?: string;
    location?: string;
    description_text?: string;
  };
  candidate: {
    full_name: string;
    email: string;
    phone?: string | null;
    city?: string | null;
    summary?: string;
    linkedin_url?: string;
    github_url?: string;
    notice_period?: string;
    expected_lpa?: number | string;
    education?: Array<{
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
    }>;
    experiences?: Array<Record<string, unknown>>;
    skills?: string[];
  };
  resume?: { label?: string; storage_path?: string | null };
  saved_answers: { question: string; answer: string }[];
};

export type SuggestResult = {
  answer: string;
  confidence: number;
  needs_manual: boolean;
  sources: { source: string; title: string }[];
};

export type AgentTask = {
  id: string;
  application_id: string;
  task_type?: string;
  status: string;
  payload_json: ApplyPacket & {
    job_id?: string;
    canonical_url?: string;
    job_title?: string;
    company_name?: string;
  };
};

export const api = {
  packet: (applicationId: string) =>
    json<ApplyPacket>(`/api/v1/agent/packet/${applicationId}`),
  suggest: async (question: string, jobContext = "", timeoutMs = 8_000) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await json<SuggestResult>("/api/v1/agent/answers/suggest", {
        method: "POST",
        body: JSON.stringify({ question, job_context: jobContext }),
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  },
  saveAnswer: (question: string, answer: string, applicationId?: string) =>
    json("/api/v1/agent/answers", {
      method: "POST",
      body: JSON.stringify({
        question,
        answer,
        application_id: applicationId,
        source: "manual",
      }),
    }),
  createTask: (applicationId: string) =>
    json<AgentTask>("/api/v1/agent/tasks", {
      method: "POST",
      body: JSON.stringify({ application_id: applicationId }),
    }),
  nextTask: (workerId: string, taskType?: "verify_posting" | "assist_apply") =>
    json<AgentTask | null>("/api/v1/agent/tasks/next", {
      method: "POST",
      body: JSON.stringify({
        worker_id: workerId,
        ...(taskType ? { task_type: taskType } : {}),
      }),
    }),
  updateTask: (
    taskId: string,
    body: { status?: string; result?: Record<string, unknown>; error?: string }
  ) =>
    json<AgentTask>(`/api/v1/agent/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  verifyResult: (
    taskId: string,
    body: {
      active: boolean;
      reason?: string;
      status_code?: number | null;
      title?: string | null;
      final_url?: string | null;
      method?: string;
    }
  ) =>
    json<AgentTask>(`/api/v1/agent/tasks/${taskId}/verify-result`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  registerWorker: (workerId: string, platform = "macos") =>
    json("/api/v1/agent/workers/register", {
      method: "POST",
      body: JSON.stringify({ worker_id: workerId, platform }),
    }),
  heartbeat: (workerId: string, status = "online", meta: Record<string, unknown> = {}) =>
    json("/api/v1/agent/workers/heartbeat", {
      method: "POST",
      body: JSON.stringify({ worker_id: workerId, status, meta }),
    }),
  workersStatus: () => json("/api/v1/agent/workers/status"),
  deleteTask: (taskId: string) =>
    json(`/api/v1/agent/tasks/${taskId}`, { method: "DELETE" }),
};
