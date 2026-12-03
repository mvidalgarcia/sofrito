import "server-only";

import { NextResponse } from "next/server";
import { z } from "zod";
import { getRecipeOwnerEmail } from "@/lib/recipe-owner";

export interface RecipeRouteContext {
  params: Promise<{ id: string }>;
}

const recipeIdSchema = z.string().uuid();

/** The signed-in owner and a well-formed recipe id, or the error response to send instead. */
export async function authorizeRecipeRequest(
  request: Request,
  context: RecipeRouteContext,
): Promise<{ ownerEmail: string; id: string } | { response: NextResponse }> {
  const ownerEmail = await getRecipeOwnerEmail(request);
  if (!ownerEmail) {
    return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const parsedId = recipeIdSchema.safeParse((await context.params).id);
  if (!parsedId.success) {
    return { response: NextResponse.json({ error: "Recipe not found" }, { status: 404 }) };
  }

  return { ownerEmail, id: parsedId.data };
}
