# BriefReady 2.0 — Architecture & AI Pipeline

## High-Level Flow

```mermaid
flowchart LR
  UI["React Client (Vite)"] -->|"POST /api/analyze"| API["Node HTTP Server (server/src/server.js)"]
  API --> RL["Rate Limiter & Security Headers"]
  RL --> VAL["Input Validator"]
  VAL --> PROMPT["Structured Prompt Builder"]
  PROMPT --> GEMINI["Gemini REST API (x-goog-api-key header)"]
  GEMINI --> PARSE["Safe JSON Parser"]
  PARSE --> NORM["Strict Schema Normalizer & Guardrails"]
  NORM --> AUDIT["Deterministic Evidence & Integrity Auditor"]
  AUDIT --> UI
```

## Key Design Principles

1. **Zero Secret Exposure**: `GEMINI_API_KEY` lives strictly on the backend environment and is sent via the `x-goog-api-key` HTTP header (never in query strings, logs, or frontend bundles).
2. **Evidence Grounding (Anti-Hallucination Layer)**: After Gemini returns structured JSON, `evidenceAuditor.js` deterministically checks every requirement's `evidence` string against `originalRequest` (case-insensitive exact substring match, then whitespace-normalized match). If a `CONFIRMED` requirement has a fabricated or missing quote:
   - It is **never silently trusted**.
   - `verification.status` is flagged as `UNVERIFIED`.
   - Its `confidence` is downgraded to `LOW`, and a warning is recorded in `meta.warnings`.
   - `CONFIRMED` requirements with zero evidence are downgraded to `UNCLEAR` so assumptions can never masquerade as confirmed scope.
3. **Atomic Extraction & Deduplication**: Normalized IDs (`R1..Rn`, `Q1..Qn`, `D1..Dn`, `C1..Cn`, `RK1..RKn`), duplicate-title suppression, and dangling-reference cleanup for `relatedRequirementIds` and `dependencies`.
4. **Contradiction Detection**: Prompt explicitly instructs the model to identify conflicting client statements without silently picking a side, returning `conflictingStatements`, `relatedRequirementIds`, and a targeted `clarificationQuestion`.
5. **Deterministic Validation & Retry**:
   - Requests to Gemini use `responseMimeType: "application/json"` and an explicit `responseSchema`.
   - Transient network/429/5xx failures retry once with exponential backoff before returning a clean `502`/`504`.
   - Request timeouts use `AbortController`.
6. **Zero-Runtime-Dependency Server**: Built using Node.js 18+ built-in modules (`http`, `crypto`, `fs`, `fetch`, `node:test`) for minimal attack surface, fast startup, and zero dependency-installation friction.
7. **Redacted Structured Logging**: Logs request ID, HTTP method/path, status, duration, input length, and error code — **never** logging raw client text or API keys.

## Teammate Dependency Note

- The repository originally contained only `client/` and empty `server/`, `docs/`, and `tests/` directories.
- `server/` implements the exact `POST /api/analyze` contract expected by `client/src/services/api.js` so the app runs end-to-end immediately once `GEMINI_API_KEY` is provided in `server/.env`.
- If a separate backend branch is maintained by Mithranmoorthy, consult `docs/API_CONTRACT.md` to align on the optional additive fields (`contradictions`, `doNotAssume`, `developerRisks`, `confidence`, `category`, `meta`).
