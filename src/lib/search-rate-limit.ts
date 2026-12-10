import "server-only";

import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { NextResponse } from "next/server";
import { ANONYMOUS_SEARCH_LIMIT, ANONYMOUS_SEARCH_WINDOW_MINUTES } from "@/lib/constants";
import { getRecipeOwnerEmail } from "@/lib/recipe-owner";
import { isMemoryRepository } from "@/lib/repositories";

const WINDOW_MS = ANONYMOUS_SEARCH_WINDOW_MINUTES * 60 * 1000;

interface SearchLimiter {
  /** Counts one search for the key; reset is when the next one is allowed, in epoch ms. */
  limit(key: string): Promise<{ success: boolean; reset: number }>;
}

const globalMemory = globalThis as typeof globalThis & {
  sofritoMemorySearches?: Map<string, number[]>;
};

/** Sliding window kept in memory, for E2E tests only. */
function memoryLimiter(): SearchLimiter {
  const searches = (globalMemory.sofritoMemorySearches ??= new Map());
  return {
    async limit(key) {
      const now = Date.now();
      const recent = (searches.get(key) ?? []).filter((time: number) => time > now - WINDOW_MS);
      const success = recent.length < ANONYMOUS_SEARCH_LIMIT;
      if (success) recent.push(now);
      searches.set(key, recent);
      return { success, reset: (recent[0] ?? now) + WINDOW_MS };
    },
  };
}

let redisLimiter: Ratelimit | undefined;

/** Redis in real deployments, memory under E2E tests, null when KV isn't configured. */
function getSearchLimiter(): SearchLimiter | null {
  if (process.env.E2E_TEST === "true" && isMemoryRepository()) return memoryLimiter();

  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;

  redisLimiter ??= new Ratelimit({
    redis: new Redis({ url, token }),
    limiter: Ratelimit.slidingWindow(
      ANONYMOUS_SEARCH_LIMIT,
      `${ANONYMOUS_SEARCH_WINDOW_MINUTES} m`,
    ),
    prefix: "ratelimit:search",
  });
  return redisLimiter;
}

/** The visitor's IP as Vercel reports it; the first hop of x-forwarded-for is the client. */
function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip") || "unknown";
}

/**
 * Signed-out visitors get a few searches per IP to protect the LLM quota; signed-in users
 * aren't limited. Returns the 429 response to send when the visitor is over the limit.
 */
export async function limitAnonymousSearch(request: Request): Promise<NextResponse | null> {
  if (await getRecipeOwnerEmail(request)) return null;

  const limiter = getSearchLimiter();
  if (!limiter) return null;

  const { success, reset } = await limiter.limit(`ip:${clientIp(request)}`);
  if (success) return null;

  const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
  return NextResponse.json(
    { error: "Too many searches", code: "rate_limited" },
    { status: 429, headers: { "Retry-After": String(retryAfter) } },
  );
}
