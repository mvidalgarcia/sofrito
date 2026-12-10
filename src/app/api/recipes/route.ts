import { NextRequest, NextResponse } from "next/server";
import { INGREDIENT_SEARCH_MAX_TOKENS, MAX_RECIPES } from "@/lib/constants";
import {
  errorResponseBody,
  generateRecipes,
  recipeWritingRules,
  type RecipeLocale,
} from "@/lib/llm-recipe";
import { ingredientSearchRequestSchema, requestError } from "@/lib/recipe-request";
import { limitAnonymousSearch } from "@/lib/search-rate-limit";

function buildPrompt(locale: RecipeLocale, servings: number) {
  return `You are an expert chef specializing in international cuisine, writing recipes for home cooks.
Suggest up to ${MAX_RECIPES} complete recipes based on the given ingredients.
- The provided ingredients are a starting point. Add any other ingredients needed to make great, authentic recipes.
- You do NOT need to use all provided ingredients. Pick the best combination per recipe.
- Return up to ${MAX_RECIPES} recipes in "recipes". If fewer make sense, return fewer.

${recipeWritingRules(locale, servings)}`;
}

export async function POST(request: NextRequest) {
  const limited = await limitAnonymousSearch(request);
  if (limited) return limited;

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
