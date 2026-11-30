import { expect, test } from "@playwright/test";
import OpenAI from "openai";
import {
  isRejectedRequest,
  parseRecipeListReply,
  parseRecipeReply,
  recipeWritingRules,
  toStrictJsonSchema,
} from "@/lib/llm-recipe";
import {
  createSavedRecipeSchema,
  llmRecipeListSchema,
  llmRecipeSchema,
} from "@/lib/recipe-validation";

const validRecipe = {
  name: "Mashed potatoes",
  ingredients: [
    { item: "potatoes", amount: "1 kg" },
    { item: "butter", amount: "50 g" },
  ],
  steps: ["Boil the potatoes for 20 minutes.", "Mash with the butter."],
  servings: 4,
  prepTime: "10 min",
  cookTime: "20 min",
};

test.describe("LLM recipe reply parsing", () => {
  test("accepts a valid recipe and forces the requested servings", () => {
    const result = parseRecipeReply(JSON.stringify({ ...validRecipe, servings: 3 }), 4);
    expect(result).toEqual({ ok: true, value: validRecipe });
  });

  test("a parsed recipe can be saved without a validation error", () => {
    const result = parseRecipeReply(JSON.stringify(validRecipe), 4);
    if (!result.ok) throw new Error(result.reason);
    expect(createSavedRecipeSchema.safeParse({ ...result.value, status: "saved" }).success).toBe(
      true,
    );
  });

  const malformed: Array<[string, unknown]> = [
    ["servings as a string", { ...validRecipe, servings: "4" }],
    ["ingredients as plain strings", { ...validRecipe, ingredients: ["potatoes", "butter"] }],
    ["missing steps", { ...validRecipe, steps: undefined }],
    ["empty steps", { ...validRecipe, steps: [] }],
    ["servings above the maximum", { ...validRecipe, servings: 15 }],
    ["empty name", { ...validRecipe, name: "  " }],
  ];

  for (const [label, reply] of malformed) {
    test(`rejects a recipe with ${label}`, () => {
      expect(parseRecipeReply(JSON.stringify(reply), 4).ok).toBe(false);
    });
  }

  test("rejects empty and non-JSON replies", () => {
    expect(parseRecipeReply("", 4).ok).toBe(false);
    expect(parseRecipeReply(null, 4).ok).toBe(false);
    expect(parseRecipeReply('Here is your recipe: {"name":', 4).ok).toBe(false);
  });

  test("ingredient search drops invalid recipes and keeps valid ones", () => {
    const reply = JSON.stringify({
      recipes: [validRecipe, { ...validRecipe, steps: [] }, { ...validRecipe, name: "Gratin" }],
    });
    const result = parseRecipeListReply(reply, 4, 3);
    if (!result.ok) throw new Error(result.reason);
    expect(result.value.map((r) => r.name)).toEqual(["Mashed potatoes", "Gratin"]);
  });

  test("ingredient search fails when no recipe is valid", () => {
    expect(parseRecipeListReply(JSON.stringify({ recipes: [] }), 4, 3).ok).toBe(false);
    expect(parseRecipeListReply(JSON.stringify([validRecipe]), 4, 3).ok).toBe(false);
  });

  test("ingredient search caps the number of recipes", () => {
    const reply = JSON.stringify({ recipes: [validRecipe, validRecipe, validRecipe, validRecipe] });
    const result = parseRecipeListReply(reply, 4, 3);
    expect(result.ok && result.value.length).toBe(3);
  });
});

test("strict JSON schema keeps the shape and drops limit keywords", () => {
  const schema = toStrictJsonSchema(llmRecipeListSchema);
  const serialized = JSON.stringify(schema);

  expect(schema).toMatchObject({
    type: "object",
    required: ["recipes"],
    additionalProperties: false,
  });
  expect(serialized).not.toMatch(/"(minLength|maxLength|minItems|maxItems|minimum|maximum)"/);
  expect(serialized).not.toContain("$schema");
  expect(serialized).toContain(
    '"required":["name","ingredients","steps","servings","prepTime","cookTime"]',
  );
});

test.describe("recipe search request validation", () => {
  const cases: Array<[string, string, unknown]> = [
    ["/api/recipe", "missing query", { servings: 2 }],
    ["/api/recipe", "blank query", { query: "   " }],
    ["/api/recipe", "query too long", { query: "a".repeat(201) }],
    ["/api/recipe", "servings above the maximum", { query: "paella", servings: 13 }],
    ["/api/recipe", "servings as a string", { query: "paella", servings: "4" }],
    ["/api/recipes", "missing ingredients", { servings: 2 }],
    ["/api/recipes", "empty ingredients", { ingredients: [] }],
    ["/api/recipes", "non-string ingredient", { ingredients: [42] }],
    ["/api/recipes", "too many ingredients", { ingredients: Array(31).fill("rice") }],
    ["/api/recipes", "servings below the minimum", { ingredients: ["rice"], servings: 0 }],
  ];

  for (const [url, label, data] of cases) {
    test(`${url} returns 400 for ${label}`, async ({ request }) => {
      const response = await request.post(url, { data });
      expect(response.status()).toBe(400);
      expect((await response.json()).error).toBeTruthy();
    });
  }
});

test.describe("provider rejections", () => {
  const badRequest = (code: string | undefined) =>
    new OpenAI.BadRequestError(400, { code, message: "rejected" }, "rejected", new Headers());

  test("a 400 such as unsupported json_schema is not retried", () => {
    expect(isRejectedRequest(badRequest("invalid_request_error"))).toBe(true);
    expect(isRejectedRequest(badRequest(undefined))).toBe(true);
  });

  test("Groq json_validate_failed is retried", () => {
    expect(isRejectedRequest(badRequest("json_validate_failed"))).toBe(false);
  });

  test("other errors are retried", () => {
    expect(isRejectedRequest(new Error("network down"))).toBe(false);
    expect(
      isRejectedRequest(new OpenAI.InternalServerError(500, undefined, "boom", new Headers())),
    ).toBe(false);
  });
});

test.describe("recipe writing rules", () => {
  test("require times, oven temperatures, weights and liquid amounts", () => {
    const rules = recipeWritingRules("en", 4);
    expect(rules).toContain("scale every amount for 4 servings");
    expect(rules).toMatch(/Cooking time in minutes/);
    expect(rules).toMatch(/Oven: the temperature, and a preheating step/);
    expect(rules).toMatch(/Ingredients you weigh .* have a weight in g or kg/);
    expect(rules).toMatch(/Ingredients you count .* have just the count/);
    expect(rules).toContain("one measure only");
    expect(rules).toMatch(/Liquids: the amount added in that step/);
    expect(rules).toMatch(/Spices and small amounts .* use spoon measures/);
  });

  test("use the locale's language and units", () => {
    expect(recipeWritingRules("es", 2)).toContain("Spanish");
    expect(recipeWritingRules("es", 2)).toContain("cucharada");
    expect(recipeWritingRules("en", 2)).toContain("°F in parentheses");
    expect(recipeWritingRules("en", 2)).toContain("Never use cups");
  });

  test("are repeated in the JSON Schema sent to the model", () => {
    const properties = toStrictJsonSchema(llmRecipeSchema).properties as Record<
      string,
      { description?: string }
    >;
    expect(properties.steps.description).toMatch(
      /time in minutes.*oven temperature.*liquid amount/,
    );
    expect(properties.ingredients.description).toMatch(/g or kg/);
    expect(properties.cookTime.description).toMatch(/matching the step times/);
  });
});
