import { NextResponse } from "next/server";
import { isMemoryPhotoStorage, memoryPhotos } from "@/lib/photo-storage";

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

/** Serves the E2E fake's photos, standing in for the public Blob URLs. */
export async function GET(_request: Request, context: RouteContext) {
  if (!isMemoryPhotoStorage()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const bytes = memoryPhotos().get((await context.params).path.join("/"));
  if (!bytes) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return new NextResponse(Buffer.from(bytes), { headers: { "Content-Type": "image/jpeg" } });
}

/** Lets tests make a photo vanish, as an expired or lost file would. */
export async function DELETE(_request: Request, context: RouteContext) {
  if (!isMemoryPhotoStorage()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  memoryPhotos().delete((await context.params).path.join("/"));
  return new NextResponse(null, { status: 204 });
}
