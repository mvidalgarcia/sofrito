import { NextResponse } from "next/server";
import { deletePhotoQuietly, getPhotoStorage } from "@/lib/photo-storage";
import { getRecipeRepository } from "@/lib/repositories";
import { authorizeRecipeRequest, type RecipeRouteContext } from "@/lib/recipe-route";
import { updateSavedRecipeSchema } from "@/lib/recipe-validation";

export async function GET(request: Request, context: RecipeRouteContext) {
  const authorization = await authorizeRecipeRequest(request, context);
  if ("response" in authorization) return authorization.response;

  try {
    const recipe = await getRecipeRepository().getById(authorization.ownerEmail, authorization.id);
    return recipe
      ? NextResponse.json(recipe)
      : NextResponse.json({ error: "Recipe not found" }, { status: 404 });
  } catch (error) {
    console.error("Failed to load recipe:", error);
    return NextResponse.json({ error: "Failed to load recipe" }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: RecipeRouteContext) {
  const authorization = await authorizeRecipeRequest(request, context);
  if ("response" in authorization) return authorization.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = updateSavedRecipeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid recipe update", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  try {
    const recipe = await getRecipeRepository().update(
      authorization.ownerEmail,
      authorization.id,
      parsed.data,
    );
    return recipe
      ? NextResponse.json(recipe)
      : NextResponse.json({ error: "Recipe not found" }, { status: 404 });
  } catch (error) {
    console.error("Failed to update recipe:", error);
    return NextResponse.json({ error: "Failed to update recipe" }, { status: 500 });
  }
}

export async function DELETE(request: Request, context: RecipeRouteContext) {
  const authorization = await authorizeRecipeRequest(request, context);
  if ("response" in authorization) return authorization.response;

  try {
    const repository = getRecipeRepository();
    const recipe = await repository.getById(authorization.ownerEmail, authorization.id);
    const deleted = await repository.delete(authorization.ownerEmail, authorization.id);
    if (!deleted) return NextResponse.json({ error: "Recipe not found" }, { status: 404 });

    // The photo belongs to this recipe alone: shares and saved copies have their own files.
    const storage = getPhotoStorage();
    if (storage) await deletePhotoQuietly(storage, recipe?.imageUrl);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error("Failed to delete recipe:", error);
    return NextResponse.json({ error: "Failed to delete recipe" }, { status: 500 });
  }
}
