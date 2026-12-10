import { NextRequest, NextResponse } from "next/server";
import { NAME_SEARCH_MAX_TOKENS } from "@/lib/constants";
import {
  errorResponseBody,
  generateRecipe,
  recipeWritingRules,
  type RecipeLocale,
} from "@/lib/llm-recipe";
import { nameSearchRequestSchema, requestError } from "@/lib/recipe-request";
import { limitAnonymousSearch } from "@/lib/search-rate-limit";

function buildPrompt(locale: RecipeLocale, servings: number) {
  return `You are an expert chef specializing in international cuisine, writing recipes for home cooks.
Give the recipe for the dish the user asks for.

${recipeWritingRules(locale, servings)}`;
}

export async function POST(request: NextRequest) {
  const limited = await limitAnonymousSearch(request);
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  const input = nameSearchRequestSchema.safeParse(body ?? {});
  if (!input.success) {
    return NextResponse.json({ error: requestError(input.error) }, { status: 400 });
  }
  const { query, locale, servings } = input.data;

  try {
    const recipe = await generateRecipe({
      system: buildPrompt(locale, servings),
      user: query,
      servings,
      maxTokens: NAME_SEARCH_MAX_TOKENS,
    });
    return NextResponse.json(recipe);
  } catch (err) {
    const { body, status } = errorResponseBody(err);
    return NextResponse.json(body, { status });
  }
}
