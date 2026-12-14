// Optional Apple Foundation Models CLI for ApplyPilot local agent.
// Build on macOS 26+ with Apple Intelligence:
//   swiftc -O -o apple-fm-suggest apple-fm-suggest.swift
// Then in local-agent/.env:
//   APPLE_FM=true
//   APPLE_FM_BIN=./scripts/apple-fm-suggest
//
// Reads prompt from stdin, prints answer to stdout.
// If FoundationModels is unavailable, prints NEEDS_USER.

import Foundation

#if canImport(FoundationModels)
import FoundationModels

@available(macOS 26.0, *)
func generate(_ prompt: String) async throws -> String {
    let model = SystemLanguageModel.default
    let session = LanguageModelSession(model: model)
    let response = try await session.respond(to: prompt)
    return response.content
}
#endif

let data = FileHandle.standardInput.readDataToEndOfFile()
let prompt = String(data: data, encoding: .utf8) ?? ""

#if canImport(FoundationModels)
if #available(macOS 26.0, *) {
    let sem = DispatchSemaphore(value: 0)
    var result = "NEEDS_USER"
    Task {
        do {
            result = try await generate(prompt)
        } catch {
            result = "NEEDS_USER"
        }
        sem.signal()
    }
    sem.wait()
    print(result)
} else {
    print("NEEDS_USER")
}
#else
print("NEEDS_USER")
#endif
