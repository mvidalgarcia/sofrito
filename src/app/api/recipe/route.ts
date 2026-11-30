import { NextRequest, NextResponse } from "next/server";
import { NAME_SEARCH_MAX_TOKENS } from "@/lib/constants";
import {
  LANGUAGE_INSTRUCTION,
  errorResponseBody,
  generateRecipe,
  type RecipeLocale,
} from "@/lib/llm-recipe";
import { nameSearchRequestSchema, requestError } from "@/lib/recipe-request";

function buildPrompt(locale: RecipeLocale, servings: number) {
  return `You are an expert chef specializing in international cuisine.
Give the recipe for the dish the user asks for. Scale all ingredient amounts for ${servings} servings.

Rules:
- ${LANGUAGE_INSTRUCTION[locale]}
- Each ingredient has an item name and an amount with its unit.
- steps lists the steps in the order the cook does them.
- servings is ${servings}.
- prepTime and cookTime are short durations such as "15 min" or "1 h 30 min".`;
}

export async function POST(request: NextRequest) {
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
