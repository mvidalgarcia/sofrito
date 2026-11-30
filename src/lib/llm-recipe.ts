import OpenAI from "openai";
import { z } from "zod";
import { DEFAULT_LLM_BASE_URL, DEFAULT_MODEL, LLM_TEMPERATURE, MAX_RETRIES } from "@/lib/constants";
import { llmRecipeListSchema, llmRecipeSchema } from "@/lib/recipe-validation";

export type LlmRecipe = z.infer<typeof llmRecipeSchema>;

export class LlmRecipeError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "LlmRecipeError";
  }
}

export const LANGUAGE_INSTRUCTION = {
  es: "Write every text field in Spanish.",
  en: "Write every text field in English.",
} as const;

export type RecipeLocale = keyof typeof LANGUAGE_INSTRUCTION;

const UNITS = {
  es: 'Use metric units (g, kg, ml, l, cm) and °C. Spoon measures are cucharada and cucharadita. Write "al gusto" for to taste.',
  en: "Use metric units (g, kg, ml, l, cm) and °C with °F in parentheses, e.g. 200 °C (400 °F). Spoon measures are tbsp and tsp. Never use cups, ounces, pounds or inches.",
} as const;

/**
 * How ingredients and steps must be written, shared by both searches. A cook
 * should be able to follow the recipe without guessing a time, a temperature
 * or a quantity.
 */
export function recipeWritingRules(locale: RecipeLocale, servings: number): string {
  return `Language: ${LANGUAGE_INSTRUCTION[locale]}
Servings: scale every amount for ${servings} servings and set servings to ${servings}.
Units: ${UNITS[locale]}

Ingredients (required):
- List every ingredient the steps use, including water, stock, oil and salt.
- Give each ingredient one measure only. Never add a second one in parentheses, e.g. write "1" for an onion, not "1 (about 150 g)".
- Ingredients you weigh (meat, fish, flour, rice, pasta, cheese, potatoes and other bulk vegetables) have a weight in g or kg, e.g. "500 g".
- Ingredients you count (an onion, a carrot, a leek, garlic cloves, eggs, bay leaves) have just the count, e.g. "1", "2 cloves" or "1 leaf". Put the size in the item, e.g. "medium onion".
- Spices and small amounts under about 15 g use spoon measures, e.g. "1 tsp" or "2 tbsp".
- Liquids have a volume in ml or l, including the water for boiling or soaking. Small amounts such as oil or vinegar may use spoon measures.
- "To taste" is allowed only for salt, pepper and garnishes.

Steps (required). Every step that uses heat, time or a liquid states the numbers:
- Cooking time in minutes, as a number or a range, e.g. "boil for 15 to 20 minutes". Never write only "until tender", "until done" or "until golden" without a time.
- Oven: the temperature, and a preheating step before the oven is first used, e.g. "bake at 200 °C for 25 minutes".
- Liquids: the amount added in that step, e.g. "cover with 1.5 l of cold water" or "add 250 ml of the stock". Never write only "add water" or "cover with water".
- When a step uses only part of an ingredient, state how much, e.g. "add 30 g of the butter", not "half the butter".

Steps (include where they apply):
- Stovetop heat level: low, medium, medium-high or high.
- Cut sizes, e.g. "3 cm chunks" or "thin 3 mm slices".
- A doneness cue next to the time, e.g. "until a knife slides in easily".
- Resting, soaking, marinating or chilling times.

Times: prepTime and cookTime are totals as short durations such as "15 min" or "1 h 30 min", and must agree with the times in the steps.`;
}

/**
 * Keywords stripped from the JSON Schema sent to the provider. Strict mode only
 * needs the shape (types, required fields, no extra keys); limits like lengths
 * and counts are not supported by every provider and are enforced by zod after
 * parsing instead.
 */
const UNSUPPORTED_KEYWORDS = new Set([
  "$schema",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "pattern",
  "format",
]);

function stripUnsupported(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripUnsupported);
  if (node === null || typeof node !== "object") return node;
  return Object.fromEntries(
    Object.entries(node)
      .filter(([key]) => !UNSUPPORTED_KEYWORDS.has(key))
      .map(([key, value]) =>
        // Keys under "properties" are field names, not keywords: keep them all.
        key === "properties"
          ? [
              key,
              Object.fromEntries(
                Object.entries(value as Record<string, unknown>).map(([name, schema]) => [
                  name,
                  stripUnsupported(schema),
                ]),
              ),
            ]
          : [key, stripUnsupported(value)],
      ),
  );
}

export function toStrictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  return stripUnsupported(z.toJSONSchema(schema)) as Record<string, unknown>;
}

type ParseResult<T> = { ok: true; value: T } | { ok: false; reason: string };

function parseJson(content: string | null | undefined): ParseResult<unknown> {
  if (!content?.trim()) return { ok: false, reason: "empty response" };
  try {
    return { ok: true, value: JSON.parse(content) };
  } catch (err) {
    return { ok: false, reason: `invalid JSON: ${err instanceof Error ? err.message : err}` };
  }
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
}

/** Parses a name-search reply. The recipe is forced to the requested servings. */
export function parseRecipeReply(
  content: string | null | undefined,
  servings: number,
): ParseResult<LlmRecipe> {
  const json = parseJson(content);
  if (!json.ok) return json;
  const result = llmRecipeSchema.safeParse(json.value);
  if (!result.success) return { ok: false, reason: formatIssues(result.error) };
  return { ok: true, value: { ...result.data, servings } };
}

/**
 * Parses an ingredient-search reply. Invalid recipes are dropped; the reply
 * only fails when no valid recipe is left.
 */
export function parseRecipeListReply(
  content: string | null | undefined,
  servings: number,
  limit: number,
): ParseResult<LlmRecipe[]> {
  const json = parseJson(content);
  if (!json.ok) return json;

  const list = z.object({ recipes: z.array(z.unknown()) }).safeParse(json.value);
  if (!list.success) return { ok: false, reason: formatIssues(list.error) };

  const reasons: string[] = [];
  const recipes = list.data.recipes.flatMap((recipe, index) => {
    const result = llmRecipeSchema.safeParse(recipe);
    if (result.success) return [{ ...result.data, servings }];
    reasons.push(`recipes.${index}: ${formatIssues(result.error)}`);
    return [];
  });

  if (reasons.length > 0) console.warn("Dropped invalid LLM recipes:", reasons.join(" | "));
  if (recipes.length === 0) {
    return { ok: false, reason: reasons.join(" | ") || "no recipes returned" };
  }
  return { ok: true, value: recipes.slice(0, limit) };
}

/**
 * True for a 400 that retrying can't fix, such as a model or provider that
 * doesn't support strict json_schema. Groq's `json_validate_failed` is also a
 * 400, but it means this particular reply broke the schema, so it is retried.
 */
export function isRejectedRequest(
  err: unknown,
): err is InstanceType<typeof OpenAI.BadRequestError> {
  return err instanceof OpenAI.BadRequestError && err.code !== "json_validate_failed";
}

function getClient() {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) {
    throw new LlmRecipeError("API not configured. Please add LLM_API_KEY in Vercel settings.", 500);
  }
  return new OpenAI({
    apiKey,
    baseURL: process.env.LLM_BASE_URL || DEFAULT_LLM_BASE_URL,
    // Our loop below already retries; keep one SDK retry for 429/5xx backoff
    // instead of the default two, so a failing provider isn't hit 9 times.
    maxRetries: 1,
  });
}

/**
 * Asks the LLM for JSON matching `schema` (strict structured outputs) and
 * validates the reply with `parse`. Structured outputs make invalid replies
 * rare; the retry loop stays as a fallback for the ones that slip through
 * (truncated output, a provider or model change).
 */
async function generateStructured<T>(options: {
  schema: z.ZodType;
  schemaName: string;
  system: string;
  user: string;
  maxTokens: number;
  parse: (content: string | null | undefined) => ParseResult<T>;
}): Promise<T> {
  const client = getClient();
  const model = process.env.LLM_MODEL || DEFAULT_MODEL;
  const jsonSchema = toStrictJsonSchema(options.schema);
  let lastError = "";

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await client.chat.completions.create({
        model,
        messages: [
          { role: "system", content: options.system },
          { role: "user", content: options.user },
        ],
        temperature: LLM_TEMPERATURE,
        max_tokens: options.maxTokens,
        response_format: {
          type: "json_schema",
          json_schema: { name: options.schemaName, strict: true, schema: jsonSchema },
        },
      });

      const choice = response.choices[0];
      const result = options.parse(choice?.message.content);
      if (result.ok) return result.value;

      lastError =
        choice?.finish_reason === "length" ? "response cut off at max_tokens" : result.reason;
      console.error(`Attempt ${attempt}/${MAX_RETRIES}: invalid recipe reply: ${lastError}`);
    } catch (err) {
      // Auth errors won't fix themselves on retry.
      if (err instanceof OpenAI.AuthenticationError) {
        throw new LlmRecipeError(
          "API not configured. Please add LLM_API_KEY in Vercel settings.",
          500,
        );
      }
      // A rejected request (e.g. a model without strict json_schema support)
      // gets the same rejection on every retry, so fail now with a clear error.
      if (isRejectedRequest(err)) {
        console.error(`Provider rejected the request: ${err.message}`);
        throw new LlmRecipeError(
          `The configured LLM rejected the request. Recipe search needs a model with strict json_schema structured outputs (see README). Provider said: ${err.message}`,
          500,
        );
      }
      lastError = err instanceof Error ? err.message : String(err);
      console.error(`Attempt ${attempt}/${MAX_RETRIES} failed: ${lastError}`);
    }
  }

  throw new LlmRecipeError(
    `Could not generate a valid recipe. Please try again. (${lastError})`,
    502,
  );
}

export function generateRecipe(options: {
  system: string;
  user: string;
  servings: number;
  maxTokens: number;
}): Promise<LlmRecipe> {
  return generateStructured({
    schema: llmRecipeSchema,
    schemaName: "recipe",
    system: options.system,
    user: options.user,
    maxTokens: options.maxTokens,
    parse: (content) => parseRecipeReply(content, options.servings),
  });
}

export function generateRecipes(options: {
  system: string;
  user: string;
  servings: number;
  maxTokens: number;
  limit: number;
}): Promise<LlmRecipe[]> {
  return generateStructured({
    schema: llmRecipeListSchema,
    schemaName: "recipes",
    system: options.system,
    user: options.user,
    maxTokens: options.maxTokens,
    parse: (content) => parseRecipeListReply(content, options.servings, options.limit),
  });
}

/** Maps a generation failure to the JSON error response the routes return. */
export function errorResponseBody(err: unknown): { body: { error: string }; status: number } {
  if (err instanceof LlmRecipeError) {
    return { body: { error: err.message }, status: err.status };
  }
  const message = err instanceof Error ? err.message : String(err);
  console.error("Recipe generation failed:", message);
  return { body: { error: message }, status: 500 };
}
