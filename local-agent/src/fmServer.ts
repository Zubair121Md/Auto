/**
 * Tiny local HTTP helper for FM Assist on this Mac.
 * Frontend tries http://127.0.0.1:8787/suggest first, then falls back to Render RAG/LLM.
 */
import http from "node:http";
import { appleFmSuggest } from "./ai/appleFm.js";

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

    if (req.method === "GET" && (req.url === "/" || req.url === "/health")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          apple_fm: process.env.APPLE_FM === "true",
          service: "applypilot-fm-local",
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
    console.log(`[fm] Local FM server on http://127.0.0.1:${PORT} (Apple FM=${process.env.APPLE_FM === "true"})`);
  });
  server.on("error", (err) => {
    console.warn("[fm] server not started:", String(err).slice(0, 120));
  });
  return server;
}
