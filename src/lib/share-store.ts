import "server-only";

import { randomInt } from "node:crypto";
import { Redis } from "@upstash/redis";
import { SHARE_TTL_DAYS } from "@/lib/constants";
import { isMemoryRepository } from "@/lib/repositories";

const SHARE_TTL_SECONDS = SHARE_TTL_DAYS * 24 * 60 * 60;

const SHARE_ID_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const SHARE_ID_LENGTH = 8;
/** 62^8 ids make a collision very unlikely; retrying covers the rare one instead of overwriting. */
const MAX_CREATE_ATTEMPTS = 3;

interface ShareStore {
  get(id: string): Promise<unknown>;
  /** Stores the recipe under a new id and returns it. Each share is its own snapshot. */
  create(recipe: unknown): Promise<string>;
}

/** Stores the recipe under the id unless it is taken; true when it was stored. */
type AddIfFree = (id: string, recipe: unknown) => Promise<boolean>;

function newShareId(): string {
  let id = "";
  for (let i = 0; i < SHARE_ID_LENGTH; i++) {
    id += SHARE_ID_ALPHABET[randomInt(SHARE_ID_ALPHABET.length)];
  }
  return id;
}

async function createWith(addIfFree: AddIfFree, recipe: unknown): Promise<string> {
  for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt++) {
    const id = newShareId();
    if (await addIfFree(id, recipe)) return id;
  }
  throw new Error("Could not find a free share id");
}

const globalMemory = globalThis as typeof globalThis & {
  sofritoMemoryShares?: Map<string, unknown>;
};

function memoryShareStore(): ShareStore {
  const shares = (globalMemory.sofritoMemoryShares ??= new Map());
  return {
    async get(id) {
      return shares.get(id) ?? null;
    },
    create(recipe) {
      return createWith(async (id, value) => {
        if (shares.has(id)) return false;
        shares.set(id, value);
        return true;
      }, recipe);
    },
  };
}

function redisShareStore(url: string, token: string): ShareStore {
  const redis = new Redis({ url, token });
  return {
    async get(id) {
      const data = await redis.get(`share:${id}`);
      return typeof data === "string" ? JSON.parse(data) : data;
    },
    create(recipe) {
      return createWith(async (id, value) => {
        const result = await redis.set(`share:${id}`, JSON.stringify(value), {
          ex: SHARE_TTL_SECONDS,
          nx: true,
        });
        return result === "OK";
      }, recipe);
    },
  };
}

/** Redis in real deployments, memory under E2E tests, null when sharing isn't configured. */
export function getShareStore(): ShareStore | null {
  if (process.env.E2E_TEST === "true" && isMemoryRepository()) return memoryShareStore();

  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  return url && token ? redisShareStore(url, token) : null;
}
