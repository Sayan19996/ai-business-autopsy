import Groq from "groq-sdk";

const GROQ_API_KEY = process.env.GROQ_API_KEY;

/**
 * Lazy init. Constructing the SDK at module scope with an undefined key
 * throws during module load, which Netlify surfaces as an opaque 503
 * before any handler code runs.
 */
let groq = null;
function getClient() {
  if (!groq) {
    groq = new Groq({
      apiKey: GROQ_API_KEY,
      timeout: 25_000,
      maxRetries: 1,
    });
  }
  return groq;
}

/**
 * Groq decommissions models aggressively — llama-3.1-70b-versatile and
 * llama-3.3-70b-versatile are both gone. Verify this ID is still listed as
 * a PRODUCTION model before deploying:
 *   curl https://api.groq.com/openai/v1/models -H "Authorization: Bearer $GROQ_API_KEY"
 * Never ship a "preview" model — those get pulled with little warning.
 */
const MODEL = "openai/gpt-oss-120b";

const MIN_IDEA_LENGTH = 10;
const MAX_IDEA_LENGTH = 2000;
const MAX_BODY_BYTES = 8 * 1024;
const MAX_OUTPUT_TOKENS = 2500;

const SYSTEM_PROMPT = `You are a startup analyst who is calibrated, not pessimistic.

Your job is to give an honest read on a business idea. That means:
- State the strongest version of the case FOR the idea before you attack it.
- Then identify the specific evidence that would falsify that case.
- A genuinely strong idea should score well. A weak one should score badly. If every idea you see scores badly, you are not analysing, you are posturing.

Rules:
- Do not invent market statistics, TAM figures, funding numbers, or competitor revenue. If you don't know, say the number is unknown and treat it as an assumption to be tested.
- Explicitly separate what you know from what you are assuming.
- Validation experiments must be things a solo founder can run in under two weeks for under $500. No "hire a research firm".
- Be concrete. "Marketing will be hard" is useless. "You need 3,000 monthly visitors at 2% conversion to hit $1k MRR, and you have no distribution channel" is useful.

Scoring scale (0-100), apply consistently:
- 0-20: fatal, no realistic path
- 21-40: serious problem, needs a different approach
- 41-60: real but unresolved, depends on execution
- 61-80: credible strength, evidence is partial
- 81-100: clear, defensible strength with obvious supporting evidence

Every score MUST be an integer between 0 and 100 (for example: 70, 45, 85). Never return single-digit scores like 6 or 7.
startupDifficulty: HIGH means HARDER to start.
competition: HIGH means a MORE FAVOURABLE competitive position.

Respond with JSON only.`;

const RESPONSE_SCHEMA = {
  name: "idea_analysis",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "overallScore",
      "verdict",
      "oneLineVerdict",
      "marketDemand",
      "competition",
      "customerPain",
      "differentiation",
      "pricingPotential",
      "startupDifficulty",
      "biggestAssumptions",
      "biggestRisks",
      "failureScenarios",
      "validationExperiments",
      "idealCustomer",
      "betterVersion",
      "first30Days",
    ],
    properties: {
      overallScore: { type: "integer" },
      verdict: { type: "string", enum: ["BUILD", "VALIDATE FIRST", "AVOID"] },
      oneLineVerdict: { type: "string" },
      marketDemand: { type: "integer" },
      competition: { type: "integer" },
      customerPain: { type: "integer" },
      differentiation: { type: "integer" },
      pricingPotential: { type: "integer" },
      startupDifficulty: { type: "integer" },
      biggestAssumptions: { type: "array", items: { type: "string" } },
      biggestRisks: { type: "array", items: { type: "string" } },
      failureScenarios: { type: "array", items: { type: "string" } },
      validationExperiments: { type: "array", items: { type: "string" } },
      idealCustomer: { type: "string" },
      betterVersion: { type: "string" },
      first30Days: { type: "array", items: { type: "string" } },
    },
  },
};

const SCORE_FIELDS = [
  "overallScore",
  "marketDemand",
  "competition",
  "customerPain",
  "differentiation",
  "pricingPotential",
  "startupDifficulty",
];

const ARRAY_FIELDS = [
  "biggestAssumptions",
  "biggestRisks",
  "failureScenarios",
  "validationExperiments",
  "first30Days",
];

const STRING_FIELDS = ["oneLineVerdict", "idealCustomer", "betterVersion"];

const VERDICTS = ["BUILD", "VALIDATE FIRST", "AVOID"];

/**
 * Open-weight models follow schemas less reliably than frontier models.
 * Normalise rather than trust: a broken field should degrade, not crash the UI.
 * Returns null if the payload is too far gone to be worth showing.
 */
function normalize(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

  const out = {};

  const rawScores = SCORE_FIELDS.map((field) => Number(raw[field]));
  const isTenScale =
    rawScores.length > 0 &&
    rawScores.every((s) => Number.isFinite(s) && s <= 10) &&
    rawScores.some((s) => s > 0);

  for (const field of SCORE_FIELDS) {
    let n = Math.round(Number(raw[field]));
    if (!Number.isFinite(n)) {
      n = 50;
    } else if (isTenScale) {
      n = n * 10;
    }
    out[field] = Math.min(100, Math.max(0, n));
  }

  out.verdict = VERDICTS.includes(raw.verdict) ? raw.verdict : "VALIDATE FIRST";

  for (const field of STRING_FIELDS) {
    out[field] = typeof raw[field] === "string" ? raw[field].trim() : "";
  }

  for (const field of ARRAY_FIELDS) {
    out[field] = Array.isArray(raw[field])
      ? raw[field].filter((v) => typeof v === "string" && v.trim()).slice(0, 10)
      : [];
  }

  // If the model produced nothing usable, don't dress up an empty shell as a result.
  const hasContent =
    out.oneLineVerdict.length > 0 || ARRAY_FIELDS.some((f) => out[f].length > 0);

  return hasContent ? out : null;
}

const json = (payload, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });

export default async (req) => {
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  if (!GROQ_API_KEY) {
    console.error("GROQ_API_KEY is not set in this environment");
    return json({ error: "Service is not configured." }, 500);
  }

  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) {
    return json({ error: "Request body too large." }, 413);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400);
  }

  const idea = typeof body?.idea === "string" ? body.idea.trim() : null;

  if (!idea || idea.length < MIN_IDEA_LENGTH) {
    return json({ error: "Please provide a more detailed business idea." }, 400);
  }

  if (idea.length > MAX_IDEA_LENGTH) {
    return json(
      { error: `Idea must be ${MAX_IDEA_LENGTH} characters or fewer.` },
      400
    );
  }

  try {
    const completion = await getClient().chat.completions.create(
      {
        model: MODEL,
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        temperature: 0.4,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: `Analyze this business idea:\n\n${idea}` },
        ],
        response_format: { type: "json_schema", json_schema: RESPONSE_SCHEMA },
      },
      { signal: req.signal }
    );

    const choice = completion.choices?.[0];

    if (choice?.finish_reason === "length") {
      console.error("Model output truncated", { ideaLength: idea.length });
      return json({ error: "Analysis was too long to complete." }, 502);
    }

    const content = choice?.message?.content;
    if (!content) {
      console.error("Empty completion", { finish: choice?.finish_reason });
      return json({ error: "Unable to analyze the business idea." }, 502);
    }

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      console.error("Model returned unparseable JSON");
      return json({ error: "Unable to analyze the business idea." }, 502);
    }

    const analysis = normalize(parsed);
    if (!analysis) {
      console.error("Model returned a structurally empty analysis");
      return json({ error: "Unable to analyze the business idea." }, 502);
    }

    return json(analysis, 200);
  } catch (error) {
    if (error?.name === "AbortError") {
      return json({ error: "Request cancelled." }, 499);
    }

    // A decommissioned model ID comes back as a 400 with code model_decommissioned.
    // Log it loudly — it is a deploy-time bug, not a user problem.
    if (error?.status === 400) {
      console.error("Groq rejected the request", {
        message: error?.message,
        model: MODEL,
      });
      return json({ error: "Unable to analyze the business idea." }, 502);
    }

    if (error?.status === 429) {
      return json(
        { error: "Analysis limit reached. Please try again shortly." },
        429
      );
    }

    if (error?.status === 503 || error?.status === 502) {
      return json({ error: "Busy right now. Try again shortly." }, 503);
    }

    // Never surface error.message to the caller — it can leak model IDs,
    // org identifiers and quota details.
    console.error("Analysis failed", {
      name: error?.name,
      status: error?.status,
      message: error?.message,
    });

    return json({ error: "Unable to analyze the business idea." }, 500);
  }
};

export const config = {
  path: ["/api/analyze", "/.netlify/functions/analyze"],
  rateLimit: {
    windowSize: 60,
    windowLimit: 30,
    aggregateBy: "ip",
  },
};