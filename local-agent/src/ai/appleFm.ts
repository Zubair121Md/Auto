/**
 * Optional on-Mac answer assist via Apple Foundation Models.
 *
 * Keep it simple: if APPLE_FM_BIN points at a local CLI that reads a prompt on
 * stdin and prints an answer, we use it. Otherwise skip (backend RAG stays primary).
 *
 * Example Swift CLI using FoundationModels can live at scripts/apple-fm-suggest
 * and be built with: swiftc -o scripts/apple-fm-suggest scripts/apple-fm-suggest.swift
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export async function appleFmSuggest(
  question: string,
  context: string
): Promise<{ answer: string; used: boolean }> {
  if (process.env.APPLE_FM !== "true") {
    return { answer: "", used: false };
  }
  const bin =
    process.env.APPLE_FM_BIN ||
    path.resolve(process.cwd(), "scripts/apple-fm-suggest");
  if (!fs.existsSync(bin)) {
    console.warn("[apple-fm] APPLE_FM=true but binary missing:", bin);
    return { answer: "", used: false };
  }

  const prompt = [
    "You help Zubair Md Ishaq fill job applications. Use ONLY this context.",
    "Never invent salary, visa, notice period, or employers.",
    "If unsure, reply exactly: NEEDS_USER",
    "",
    "Context:",
    context.slice(0, 4000),
    "",
    "Question:",
    question,
    "",
    "Answer only:",
  ].join("\n");

  try {
    const answer = await runBin(bin, prompt);
    const trimmed = answer.trim();
    if (!trimmed || /^NEEDS_USER/i.test(trimmed)) {
      return { answer: "", used: true };
    }
    return { answer: trimmed, used: true };
  } catch (err) {
    console.warn("[apple-fm] failed:", String(err).slice(0, 120));
    return { answer: "", used: false };
  }
}

function runBin(bin: string, prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, [], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => {
      out += String(d);
    });
    child.stderr.on("data", (d) => {
      err += String(d);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(err || `exit ${code}`));
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}
