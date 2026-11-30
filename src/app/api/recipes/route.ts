import { NextRequest, NextResponse } from "next/server";
import { INGREDIENT_SEARCH_MAX_TOKENS, MAX_RECIPES } from "@/lib/constants";
import {
  LANGUAGE_INSTRUCTION,
  errorResponseBody,
  generateRecipes,
  type RecipeLocale,
} from "@/lib/llm-recipe";
import { ingredientSearchRequestSchema, requestError } from "@/lib/recipe-request";

function buildPrompt(locale: RecipeLocale, servings: number) {
  return `You are an expert chef specializing in international cuisine.
Suggest up to ${MAX_RECIPES} complete recipes based on the given ingredients. Scale all ingredient amounts for ${servings} servings.

Rules:
- ${LANGUAGE_INSTRUCTION[locale]}
- The provided ingredients are a starting point. Add any other ingredients needed to make great, authentic recipes.
- You do NOT need to use all provided ingredients. Pick the best combination per recipe.
- Return up to ${MAX_RECIPES} recipes in "recipes". If fewer make sense, return fewer.
- Each ingredient has an item name and an amount with its unit.
- steps lists the steps in the order the cook does them.
- servings is ${servings}.
- prepTime and cookTime are short durations such as "15 min" or "1 h 30 min".`;
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const input = ingredientSearchRequestSchema.safeParse(body ?? {});
  if (!input.success) {
    return NextResponse.json({ error: requestError(input.error) }, { status: 400 });
  }
  const { ingredients, locale, servings } = input.data;

  try {
    const recipes = await generateRecipes({
      system: buildPrompt(locale, servings),
      user: `Suggest recipes using these ingredients as a starting point. Add any other ingredients needed: ${ingredients.join(", ")}`,
      servings,
      maxTokens: INGREDIENT_SEARCH_MAX_TOKENS,
      limit: MAX_RECIPES,
    });
    return NextResponse.json({ recipes });
  } catch (err) {
    const { body, status } = errorResponseBody(err);
    return NextResponse.json(body, { status });
  }
}
