import AppError from "../utils/error.js";
import aiConfig from "../config/ai.js";
import logger from "../utils/logger.js";

const planSchema = {
  type: "object",
  properties: {
    summary: { type: "string" },
    ideas: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          description: { type: "string" },
        },
        required: ["title", "description"],
        additionalProperties: false,
      },
    },
    tasks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          description: { type: "string" },
          priority: { type: "string", enum: ["low", "medium", "high"] },
        },
        required: ["title", "description", "priority"],
        additionalProperties: false,
      },
    },
  },
  required: ["summary", "ideas", "tasks"],
  additionalProperties: false,
};

const classificationSchema = {
  type: "object",
  properties: {
    type: { type: "string", enum: ["task", "idea"] },
    reason: { type: "string" },
  },
  required: ["type", "reason"],
  additionalProperties: false,
};

const getResponseText = (result) => {
  if (typeof result.output_text === "string" && result.output_text.trim()) {
    return result.output_text.trim();
  }

  return (result.output || [])
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content || [])
    .filter((item) => item.type === "output_text" && typeof item.text === "string")
    .map((item) => item.text)
    .join("")
    .trim();
};

const parseResponseJson = (result) => {
  const output = getResponseText(result);
  if (!output) {
    const refusal = (result.output || [])
      .filter((item) => item.type === "message")
      .flatMap((item) => item.content || [])
      .find((item) => item.type === "refusal");
    if (refusal) throw new AppError("AI service refused this text", 422);

    const reason = result.incomplete_details?.reason;
    throw new AppError(
      reason ? `AI response was incomplete (${reason})` : "AI service returned an empty response",
      502,
    );
  }

  try {
    return JSON.parse(output);
  } catch {
    throw new AppError("AI service returned an invalid response", 502);
  }
};

const handleProviderError = async (response, operation) => {
  const body = await response.json().catch(() => ({}));
  const providerError = body?.error || {};
  const code =
    typeof providerError.code === "string" ? providerError.code : "unknown";
  const type =
    typeof providerError.type === "string" ? providerError.type : "unknown";

  // Log provider metadata only. Avoid logging prompts, credentials, or raw
  // provider response bodies.
  logger.warn(
    `OpenAI ${operation} request failed (HTTP ${response.status}, ${type}, ${code})`,
  );

  if (
    response.status === 429 &&
    ["insufficient_quota", "credit_balance_exhausted", "billing_hard_limit_reached"].includes(code)
  ) {
    throw new AppError(
      "AI API credits are exhausted. Add credits to the OpenAI API account to continue.",
      503,
    );
  }

  if (response.status === 429) {
    throw new AppError("AI service is rate limited. Try again shortly.", 429);
  }

  if (response.status === 401 || response.status === 403) {
    throw new AppError(
      "AI service credentials are invalid or do not have access to the configured model.",
      503,
    );
  }

  if (response.status === 400) {
    throw new AppError(
      "AI request was rejected. Check the configured model and request settings.",
      502,
    );
  }

  throw new AppError(
    operation === "classification"
      ? "AI service could not classify the text"
      : "AI service could not generate a plan",
    502,
  );
};

class AiService {
  async classifyTaskOrIdea(text) {
    if (!aiConfig.apiKey) {
      throw new AppError("Set OPENAI_API_KEY in backend/.env to enable AI features", 503);
    }

    let response;
    try {
      response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${aiConfig.apiKey}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({
          model: aiConfig.model,
          instructions: aiConfig.instructions.classifyTaskOrIdea,
          input: text,
          text: {
            format: {
              type: "json_schema",
              name: "task_idea_classification",
              strict: true,
              schema: classificationSchema,
            },
          },
        }),
      });
    } catch {
      throw new AppError("AI service is temporarily unavailable", 502);
    }

    if (!response.ok) {
      await handleProviderError(response, "classification");
    }

    const result = await response.json();
    return parseResponseJson(result);
  }

  async planTaskAndIdeas({ task, idea, text }) {
    if (!aiConfig.apiKey) {
      throw new AppError("Set OPENAI_API_KEY in backend/.env to enable AI features", 503);
    }

    const input = [
      task ? `Task: ${task}` : null,
      idea ? `Idea: ${idea}` : null,
      text ? `Text: ${text}` : null,
    ].filter(Boolean).join("\n");

    let response;
    try {
      response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${aiConfig.apiKey}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({
          model: aiConfig.model,
          instructions: aiConfig.instructions.planTaskAndIdeas,
          input,
          text: {
            format: {
              type: "json_schema",
              name: "task_idea_plan",
              strict: true,
              schema: planSchema,
            },
          },
        }),
      });
    } catch {
      throw new AppError("AI service is temporarily unavailable", 502);
    }

    if (!response.ok) {
      await handleProviderError(response, "planning");
    }

    const result = await response.json();
    return parseResponseJson(result);
  }
}

export default new AiService();
