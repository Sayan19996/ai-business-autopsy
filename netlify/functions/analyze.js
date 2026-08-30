import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

export default async (req) => {
  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ error: "Method not allowed" }),
      {
        status: 405,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  try {
    const body = await req.json();

    const idea = body.idea;

    if (!idea || idea.trim().length < 10) {
      return new Response(
        JSON.stringify({
          error: "Please provide a more detailed business idea.",
        }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    const response = await client.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        {
          role: "system",
          content: "You are an extremely skeptical startup analyst. Your job is NOT to encourage the entrepreneur. Your job is to find reasons why the business idea could fail. Return your analysis as JSON with exactly these fields: { \"overallScore\": number, \"verdict\": \"BUILD\" | \"VALIDATE FIRST\" | \"AVOID\", \"oneLineVerdict\": string, \"marketDemand\": number, \"competition\": number, \"customerPain\": number, \"differentiation\": number, \"pricingPotential\": number, \"startupDifficulty\": number, \"biggestAssumptions\": [string], \"biggestRisks\": [string], \"failureScenarios\": [string], \"validationExperiments\": [string], \"idealCustomer\": string, \"betterVersion\": string, \"first30Days\": [string] }. Scores must be between 0 and 100. Be skeptical. Do not invent precise market statistics unless they are provided. Clearly distinguish assumptions from facts."
        },
        {
          role: "user",
          content: `Analyze the following business idea:\n\n${idea}`
        }
      ],
      response_format: { type: "json_object" },
    });

    return new Response(response.choices[0].message.content, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
      },
    });

  } catch (error) {
    console.error(error);

    if (error?.status === 429 || error?.code === "insufficient_quota") {
      return new Response(
        JSON.stringify({
          error: "The AI service is temporarily unavailable (quota exceeded). Please try again later.",
        }),
        {
          status: 503,
          headers: {
            "Content-Type": "application/json",
          },
        }
      );
    }

    return new Response(
      JSON.stringify({
        error: "Unable to analyze the business idea.",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
        },
      }
    );
  }
};