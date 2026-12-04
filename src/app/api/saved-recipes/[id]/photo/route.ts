import { NextResponse } from "next/server";
import { MAX_PHOTO_BYTES } from "@/lib/constants";
import { deletePhotoQuietly, getPhotoStorage } from "@/lib/photo-storage";
import { getRecipeRepository } from "@/lib/repositories";
import { authorizeRecipeRequest, type RecipeRouteContext } from "@/lib/recipe-route";

/** Every JPEG starts with these bytes; the browser always re-encodes photos to JPEG. */
function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/** Adds or replaces the photo. The body is the resized JPEG itself. */
export async function PUT(request: Request, context: RecipeRouteContext) {
  const authorization = await authorizeRecipeRequest(request, context);
  if ("response" in authorization) return authorization.response;

  const storage = getPhotoStorage();
  if (!storage) {
    return NextResponse.json({ error: "Photo storage not configured" }, { status: 503 });
  }

  if (Number(request.headers.get("content-length") ?? 0) > MAX_PHOTO_BYTES) {
    return NextResponse.json({ error: "Photo too large" }, { status: 413 });
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > MAX_PHOTO_BYTES) {
    return NextResponse.json({ error: "Photo too large" }, { status: 413 });
  }
  if (!isJpeg(bytes)) {
    return NextResponse.json({ error: "Photo must be a JPEG" }, { status: 415 });
  }

  const { ownerEmail, id } = authorization;
  const repository = getRecipeRepository();
  let imageUrl: string | undefined;
  try {
    const recipe = await repository.getById(ownerEmail, id);
    if (!recipe) return NextResponse.json({ error: "Recipe not found" }, { status: 404 });

    imageUrl = await storage.put(`recipes/${id}/photo.jpg`, bytes);
    const updated = await repository.update(ownerEmail, id, { imageUrl });
    if (!updated) {
      await deletePhotoQuietly(storage, imageUrl);
      return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
    }
    // Only drop the old file once the recipe points at the new one.
    if (recipe.imageUrl !== imageUrl) await deletePhotoQuietly(storage, recipe.imageUrl);
    return NextResponse.json(updated);
  } catch (error) {
    console.error("Failed to save photo:", error);
    if (imageUrl) await dropUnattachedPhoto(ownerEmail, id, imageUrl);
    return NextResponse.json({ error: "Failed to save photo" }, { status: 500 });
  }
}

/**
 * After a failed update the write may still have landed, so the new file goes only once the
 * recipe is seen not to use it. If even that read fails, the file stays: an orphan costs only
 * storage, a deleted photo the recipe points at is a broken image.
 */
async function dropUnattachedPhoto(ownerEmail: string, id: string, imageUrl: string) {
  try {
    const recipe = await getRecipeRepository().getById(ownerEmail, id);
    const storage = getPhotoStorage();
    if (storage && recipe?.imageUrl !== imageUrl) await deletePhotoQuietly(storage, imageUrl);
  } catch (error) {
    console.error("Failed to check the photo after a failed save:", error);
  }
}

export async function DELETE(request: Request, context: RecipeRouteContext) {
  const authorization = await authorizeRecipeRequest(request, context);
  if ("response" in authorization) return authorization.response;

  const { ownerEmail, id } = authorization;
  try {
    const repository = getRecipeRepository();
    const recipe = await repository.getById(ownerEmail, id);
    if (!recipe) return NextResponse.json({ error: "Recipe not found" }, { status: 404 });

    const updated = await repository.update(ownerEmail, id, { imageUrl: null });
    // Deleted meanwhile; deleting the recipe already took its photo with it.
    if (!updated) return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
    const storage = getPhotoStorage();
    if (storage) await deletePhotoQuietly(storage, recipe.imageUrl);
    return NextResponse.json(updated);
  } catch (error) {
    console.error("Failed to remove photo:", error);
    return NextResponse.json({ error: "Failed to remove photo" }, { status: 500 });
  }
}
