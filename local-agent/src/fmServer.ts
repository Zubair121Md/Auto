/**
 * Tiny local HTTP helper for FM Assist + instant Assist wake on this Mac.
 * Frontend tries http://127.0.0.1:8787 first after Help fill.
 */
import http from "node:http";
import { appleFmSuggest } from "./ai/appleFm.js";
import { wakeAssist } from "./assistWake.js";
import type { DirectJob } from "./packetCache.js";

const PORT = Number(process.env.FM_PORT || 8787);

export function startFmServer(): http.Server {
  const server = http.createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    // A restarted worker takes the port over from a stale one. The custom header is not
    // CORS-allowed, so web pages cannot trigger this.
    if (req.method === "POST" && req.url === "/shutdown" && req.headers["x-applypilot-takeover"] === "1") {
      res.writeHead(200).end();
      console.log("[fm] newer worker took over — exiting");
      setTimeout(() => process.exit(0), 50);
      return;
    }

    if (req.method === "GET" && (req.url === "/" || req.url === "/health")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          apple_fm: process.env.APPLE_FM === "true",
          service: "applypilot-fm-local",
          assist_wake: true,
        })
      );
      return;
    }

    // Instant: Jobs "Help fill" → wake worker so Chrome opens without waiting for poll
    if (req.method === "POST" && (req.url === "/assist" || req.url === "/assist/wake")) {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      let body: { task_id?: string; application_id?: string; job?: DirectJob } = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch {
        body = {};
      }
      const direct = await wakeAssist(body.job?.canonical_url ? body.job : undefined);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          woken: true,
          direct,
          task_id: body.task_id || null,
          application_id: body.application_id || null,
        })
      );
      return;
    }

    if (req.method === "POST" && req.url === "/suggest") {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      let body: { question?: string; context?: string } = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch {
        body = {};
      }
      const question = (body.question || "").trim();
      if (!question) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "question required" }));
        return;
      }
      const fm = await appleFmSuggest(question, body.context || "");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          answer: fm.answer,
          used: fm.used,
          source: fm.used && fm.answer ? "apple_fm" : "unavailable",
        })
      );
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });

  server.listen(PORT, "127.0.0.1", () => {
    console.log(
      `[fm] Local FM+wake on http://127.0.0.1:${PORT} (Apple FM=${process.env.APPLE_FM === "true"})`
    );
  });
  let tookOver = false;
  server.on("error", async (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE" && !tookOver) {
      tookOver = true;
      await fetch(`http://127.0.0.1:${PORT}/shutdown`, {
        method: "POST",
        headers: { "x-applypilot-takeover": "1" },
        signal: AbortSignal.timeout(2_000),
      }).catch(() => undefined);
      setTimeout(() => server.listen(PORT, "127.0.0.1"), 500);
      return;
    }
    console.warn("[fm] server not started:", String(err).slice(0, 120));
  });
  return server;
}
