import { NextRequest, NextResponse } from "next/server";
import { SHARE_TTL_DAYS } from "@/lib/constants";
import { copyPhotoQuietly } from "@/lib/photo-storage";
import { getRecipeOwnerEmail } from "@/lib/recipe-owner";
import { shareRecipeSchema } from "@/lib/recipe-validation";
import { getShareStore } from "@/lib/share-store";

export async function POST(request: NextRequest) {
  // Anyone can open a share, but only signed-in users can create one.
  if (!(await getRecipeOwnerEmail(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const store = getShareStore();
  if (!store) {
    return NextResponse.json({ error: "KV not configured" }, { status: 500 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = shareRecipeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid recipe", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { imageUrl: sourceImageUrl, ...recipe } = parsed.data;
  // The share gets its own photo file that expires with it, so the owner replacing or deleting
  // theirs never changes what the link shows. A photo we can't copy is left out.
  const imageUrl = await copyPhotoQuietly(sourceImageUrl, "shares/photo.jpg", {
    ttlDays: SHARE_TTL_DAYS,
  });
  const id = await store.create(imageUrl ? { ...recipe, imageUrl } : recipe);

  return NextResponse.json({ id });
}

export async function GET(request: NextRequest) {
  const store = getShareStore();
  if (!store) {
    return NextResponse.json({ error: "KV not configured" }, { status: 500 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  const recipe = await store.get(id);
  if (!recipe) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(recipe);
}
