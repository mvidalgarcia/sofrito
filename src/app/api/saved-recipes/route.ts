import { NextResponse } from "next/server";
import { copyPhotoQuietly, deletePhotoQuietly, getPhotoStorage } from "@/lib/photo-storage";
import { getRecipeOwnerEmail } from "@/lib/recipe-owner";
import { getRecipeRepository } from "@/lib/repositories";
import { createSavedRecipeSchema } from "@/lib/recipe-validation";
import type { RecipeStatus, SavedRecipe } from "@/lib/types";

const VALID_STATUSES = new Set<RecipeStatus>(["saved", "made"]);

export async function GET(request: Request) {
  const ownerEmail = await getRecipeOwnerEmail(request);
  if (!ownerEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const statusParam = new URL(request.url).searchParams.get("status");
  if (statusParam && !VALID_STATUSES.has(statusParam as RecipeStatus)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }

  try {
    const recipes = await getRecipeRepository().list(
      ownerEmail,
      statusParam ? (statusParam as RecipeStatus) : undefined,
    );
    return NextResponse.json(recipes);
  } catch (error) {
    console.error("Failed to list saved recipes:", error);
    return NextResponse.json({ error: "Failed to load recipes" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const ownerEmail = await getRecipeOwnerEmail(request);
  if (!ownerEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = createSavedRecipeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid recipe", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { imageUrl: sourceImageUrl, ...fields } = parsed.data;
  const repository = getRecipeRepository();
  let recipe;
  try {
    recipe = await repository.create(ownerEmail, fields);
  } catch (error) {
    console.error("Failed to save recipe:", error);
    return NextResponse.json({ error: "Failed to save recipe" }, { status: 500 });
  }
  return NextResponse.json(await attachCopiedPhoto(ownerEmail, recipe, sourceImageUrl), {
    status: 201,
  });
}

/**
 * Saving someone's shared recipe keeps their photo, as a copy this recipe owns. The recipe is
 * already saved by then, so any failure here leaves it without a photo, as a failed copy does.
 */
async function attachCopiedPhoto(
  ownerEmail: string,
  recipe: SavedRecipe,
  sourceImageUrl: string | undefined,
): Promise<SavedRecipe> {
  const imageUrl = await copyPhotoQuietly(sourceImageUrl, `recipes/${recipe.id}/photo.jpg`);
  if (!imageUrl) return recipe;
  try {
    return (await getRecipeRepository().update(ownerEmail, recipe.id, { imageUrl })) ?? recipe;
  } catch (error) {
    console.error("Failed to attach copied photo:", error);
    const storage = getPhotoStorage();
    if (storage) await deletePhotoQuietly(storage, imageUrl);
    return recipe;
  }
}
