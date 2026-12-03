import "server-only";

import { randomUUID } from "node:crypto";
import { copy, del, put } from "@vercel/blob";
import { isMemoryRepository } from "@/lib/repositories";

/** Photos get random names, so a URL's content never changes and can be cached for good. */
const PHOTO_CACHE_SECONDS = 60 * 60 * 24 * 365;
const PHOTO_CONTENT_TYPE = "image/jpeg";
/** Path the E2E fake serves its photos from (see src/app/api/test/photos). */
export const MEMORY_PHOTO_PREFIX = "/api/test/photos/";

export interface PhotoStorage {
  /** Stores JPEG bytes under a random name next to `pathname` and returns the public URL. */
  put(pathname: string, bytes: Uint8Array): Promise<string>;
  /** Copies one of our photos to a new random name; `ttlDays` makes the copy expire. */
  copy(url: string, pathname: string, options?: { ttlDays?: number }): Promise<string>;
  delete(url: string): Promise<void>;
  /** True only for photos in this store. Never copy, fetch or show any other URL. */
  owns(url: string): boolean;
}

/** The public host of the connected Blob store, e.g. abc123.public.blob.vercel-storage.com. */
function blobHost(): string | null {
  const storeId = process.env.BLOB_STORE_ID;
  if (storeId)
    return `${storeId.replace(/^store_/, "").toLowerCase()}.public.blob.vercel-storage.com`;
  // Read-write tokens embed the store id: vercel_blob_rw_<storeId>_<secret>.
  const tokenStoreId = process.env.BLOB_READ_WRITE_TOKEN?.split("_")[3];
  return tokenStoreId ? `${tokenStoreId.toLowerCase()}.public.blob.vercel-storage.com` : null;
}

function blobPhotoStorage(host: string): PhotoStorage {
  return {
    async put(pathname, bytes) {
      const blob = await put(pathname, Buffer.from(bytes), {
        access: "public",
        addRandomSuffix: true,
        contentType: PHOTO_CONTENT_TYPE,
        cacheControlMaxAge: PHOTO_CACHE_SECONDS,
      });
      return blob.url;
    },
    async copy(url, pathname, options) {
      const blob = await copy(url, pathname, {
        access: "public",
        addRandomSuffix: true,
        contentType: PHOTO_CONTENT_TYPE,
        cacheControlMaxAge: PHOTO_CACHE_SECONDS,
        ...(options?.ttlDays ? { ttlDays: options.ttlDays } : {}),
      });
      return blob.url;
    },
    async delete(url) {
      await del(url);
    },
    owns(url) {
      try {
        const parsed = new URL(url);
        return parsed.protocol === "https:" && parsed.host === host;
      } catch {
        return false;
      }
    },
  };
}

const globalMemory = globalThis as typeof globalThis & {
  sofritoMemoryPhotos?: Map<string, Uint8Array>;
};

/** In-memory photos for E2E tests, so Playwright never touches the real store. */
export function memoryPhotos(): Map<string, Uint8Array> {
  return (globalMemory.sofritoMemoryPhotos ??= new Map());
}

function withRandomSuffix(pathname: string): string {
  const dot = pathname.lastIndexOf(".");
  const suffix = randomUUID().replaceAll("-", "");
  return dot === -1
    ? `${pathname}-${suffix}`
    : `${pathname.slice(0, dot)}-${suffix}${pathname.slice(dot)}`;
}

function memoryPhotoStorage(): PhotoStorage {
  const photos = memoryPhotos();
  const pathnameOf = (url: string) => url.slice(MEMORY_PHOTO_PREFIX.length);
  const storage: PhotoStorage = {
    async put(pathname, bytes) {
      const stored = withRandomSuffix(pathname);
      photos.set(stored, bytes);
      return `${MEMORY_PHOTO_PREFIX}${stored}`;
    },
    async copy(url, pathname) {
      const bytes = photos.get(pathnameOf(url));
      if (!bytes) throw new Error("Photo not found");
      return storage.put(pathname, bytes);
    },
    async delete(url) {
      photos.delete(pathnameOf(url));
    },
    owns(url) {
      return url.startsWith(MEMORY_PHOTO_PREFIX) && !url.includes("..");
    },
  };
  return storage;
}

export function isMemoryPhotoStorage(): boolean {
  return process.env.E2E_TEST === "true" && isMemoryRepository();
}

/** Blob in real deployments, memory under E2E tests, null when no store is connected. */
export function getPhotoStorage(): PhotoStorage | null {
  if (isMemoryPhotoStorage()) return memoryPhotoStorage();
  const host = blobHost();
  return host ? blobPhotoStorage(host) : null;
}

/** Deletes a photo without failing the request around it; a leftover file is only storage. */
export async function deletePhotoQuietly(storage: PhotoStorage, url: string | undefined) {
  if (!url || !storage.owns(url)) return;
  try {
    await storage.delete(url);
  } catch (error) {
    console.error("Failed to delete photo:", error);
  }
}

/** Copies a photo for a new owner; null when there is none to copy or the copy fails. */
export async function copyPhotoQuietly(
  url: unknown,
  pathname: string,
  options?: { ttlDays?: number },
): Promise<string | null> {
  const storage = getPhotoStorage();
  // Callers pass client input as is (the share body is unvalidated JSON).
  if (typeof url !== "string" || !storage?.owns(url)) return null;
  try {
    return await storage.copy(url, pathname, options);
  } catch (error) {
    console.error("Failed to copy photo:", error);
    return null;
  }
}
