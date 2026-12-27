# BriefReady 2.0 — API Contract

> **Status:** Preserves full compatibility with `client/src/services/api.js` (`validateAnalysisResponse`).  
> **Coordination note (Mithranmoorthy / Team):** Core required fields remain **unchanged**. New intelligence fields (`contradictions`, `doNotAssume`, `developerRisks`, `meta`, and requirement-level `confidence`/`category`) are strictly **optional and additive** so existing frontend/backend integrations continue to work without breaking changes.

---

## Endpoints

### `GET /api/health`
Health and readiness probe. Never exposes secret values or API keys.

**Response (`200 OK`):**
```json
{
  "status": "ok",
  "service": "briefready-server",
  "version": "2.0.0",
  "provider": "gemini",
  "model": "gemini-3.5-flash-lite",
  "aiConfigured": true,
  "timestamp": "2026-12-27T04:30:00.000Z"
}
```

### `POST /api/analyze`
Analyzes a raw client request and returns a validated, evidence-grounded project brief.

**Request body:**
```json
{
  "requestText": "I need a modern website for my business with login, dashboard, payment, and some attractive features.",
  "projectType": "Website"
}
```
- `requestText` (`string`, **required**): 3 to 20,000 characters after trimming.
- `projectType` (`string`, *optional*): Context hint (e.g., `Website`, `E-commerce`, `Mobile application`). Does not break clients that send only `{ requestText }`.

**Response (`200 OK`):**
```json
{
  "originalRequest": "Exact unmodified trimmed client input",
  "summary": "Concise neutral summary of explicitly stated scope and key open uncertainties.",
  "requirements": [
    {
      "id": "R1",
      "title": "User authentication (login)",
      "status": "CONFIRMED",
      "evidence": "login",
      "reason": "Client explicitly requested a login capability, though auth method and roles are unspecified.",
      "priority": "BLOCKER",
      "confidence": "HIGH",
      "category": "Authentication",
      "verification": {
        "status": "VERIFIED",
        "matchType": "EXACT_SUBSTRING",
        "note": "Exact verbatim quote verified against originalRequest."
      },
      "dependencies": [],
      "blockedBy": ["R5"],
      "blocks": ["R2"]
    }
  ],
  "clientQuestions": [
    {
      "id": "Q1",
      "question": "Which payment provider would you like to integrate (e.g., Razorpay, Stripe, PayPal), and do you need refunds or subscriptions?",
      "relatedRequirementIds": ["R3"],
      "priority": "BLOCKER",
      "whyItMatters": "Payment provider choice determines compliance, transaction fees, backend webhooks, and onboarding timeline.",
      "reason": "Payment was requested without specifying gateway, currency, or payment flow.",
      "resolved": false
    }
  ],
  "deliverables": [
    {
      "id": "D1",
      "title": "Discovery clarification summary & approved project brief",
      "done": false
    }
  ],
  "assumptions": [
    "Do NOT assume whether social login, 2FA, or role-based access is required."
  ],
  "doNotAssume": [
    "Specific payment gateway (Stripe vs Razorpay) is not decided.",
    "Admin vs standard user roles are not confirmed."
  ],
  "contradictions": [
    {
      "id": "C1",
      "title": "Public access vs mandatory login",
      "description": "The client requested a publicly viewable website while also requiring login on all pages.",
      "conflictingStatements": [
        "make it a public website anyone can browse",
        "all pages must require login"
      ],
      "relatedRequirementIds": ["R1", "R2"],
      "clarificationQuestion": "Which pages should be visible to anonymous visitors, and which pages must require login?",
      "severity": "HIGH"
    }
  ],
  "developerRisks": [
    {
      "id": "RK1",
      "title": "Undefined dashboard metrics & data model",
      "detail": "Building a dashboard without confirming KPIs, data sources, and user roles risks costly rework.",
      "severity": "HIGH",
      "relatedRequirementIds": ["R2"]
    }
  ],
  "acceptanceCriteria": [
    "Client confirms target payment gateway before checkout implementation begins."
  ],
  "dependencies": [
    {
      "fromRequirementId": "R2",
      "relationType": "DEPENDS_ON",
      "toRequirementId": "R1",
      "reason": "Dashboard access depends on authentication setup."
    }
  ],
  "meta": {
    "schemaVersion": "2.0",
    "provider": "gemini",
    "model": "gemini-3.5-flash-lite",
    "analysisMode": "LIVE_AI",
    "analyzedAt": "2026-12-27T04:30:00.000Z",
    "evidenceAudit": {
      "totalRequirements": 6,
      "verifiedQuotes": 3,
      "unverifiedQuotes": 0,
      "missingEvidenceItems": 3
    },
    "warnings": []
  }
}
```

### Error Responses

All error responses return JSON with `{ error: string, code: string }`:

| HTTP Status | `code` | Meaning |
| --- | --- | --- |
| `400` | `VALIDATION_ERROR` | Missing, empty, invalid JSON, or overly short/long `requestText` |
| `404` | `NOT_FOUND` | Unknown endpoint |
| `405` | `METHOD_NOT_ALLOWED` | Wrong HTTP method |
| `413` | `PAYLOAD_TOO_LARGE` | Body exceeds maximum byte limit |
| `429` | `RATE_LIMITED` | Too many requests from client IP within the rate-limit window |
| `502` | `AI_PROVIDER_ERROR` | Upstream Gemini API error or invalid response |
| `503` | `AI_NOT_CONFIGURED` | `GEMINI_API_KEY` is missing on the server |
| `504` | `AI_TIMEOUT` | Upstream Gemini API request timed out |
| `500` | `INTERNAL_ERROR` | Unexpected server failure (details redacted in response) |

---

## Core Field Compatibility Table

| Field | Required? | Status | Notes |
| --- | --- | --- | --- |
| `originalRequest` | Yes | Existing | Always overwritten server-side with exact trimmed input |
| `summary` | Yes | Existing | Neutral, assumption-free scope summary |
| `requirements[]` | Yes | Existing | Each has `id`, `title`, `status`, `evidence`, `reason` |
| `requirements[].status` | Yes | Existing | Strictly `CONFIRMED` \| `UNCLEAR` \| `MISSING` |
| `requirements[].priority` | Optional | Existing | `BLOCKER` \| `HIGH` \| `LATER` |
| `requirements[].confidence` | Optional | **Additive** | `HIGH` \| `MEDIUM` \| `LOW` |
| `requirements[].category` | Optional | **Additive** | Short domain label (e.g., `Authentication`, `Payments`) |
| `requirements[].verification` | Optional | Existing | Server-computed verbatim quote audit result |
| `requirements[].dependencies` / `blockedBy` / `blocks` | Optional | Existing | Requirement IDs referencing valid extracted requirements |
| `clientQuestions[]` | Yes | Existing | `id`, `question`, `relatedRequirementIds`, optional `whyItMatters`, `reason`, `priority`, `resolved` |
| `deliverables[]` | Yes | Existing | `id`, `title`, `done` (`false` initially) |
| `assumptions[]` | Optional | Existing | Explicit caution list of things that must NOT be assumed |
| `doNotAssume[]` | Optional | **Additive** | Developer-focused "do not assume" guardrails |
| `contradictions[]` | Optional | **Additive** | Detected conflicts between client statements |
| `developerRisks[]` | Optional | **Additive** | Technical/delivery risks tied to requirements |
| `acceptanceCriteria[]` | Optional | Existing | Clarified readiness criteria |
| `dependencies[]` | Optional | Existing | Directed requirement links |
| `meta` | Optional | **Additive** | Provider/model/mode/audit metadata (zero secrets) |
