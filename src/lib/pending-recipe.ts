import { z } from "zod";
import { toShareableRecipe, type ShareableRecipe } from "@/lib/recipe-share";
import { shareRecipeSchema } from "@/lib/recipe-validation";
import type { Recipe } from "@/lib/types";

export const PENDING_RECIPE_KEY = "sofrito:pending-recipe";

/** Long enough to finish signing in, short enough not to resurrect a stale recipe. */
const PENDING_RECIPE_TTL_MS = 60 * 60 * 1000;

const pendingRecipeSchema = z.object({
  version: z.literal(1),
  savedAt: z.number().int().positive(),
  recipe: shareRecipeSchema,
});

type PendingRecipeStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * Remember a guest's search result across the sign-in redirect, so "Keep this
 * recipe" does not lose the very recipe they wanted to save. Only the recipe's
 * own fields are stored, in this tab's sessionStorage. Returns false when
 * storage is unavailable; signing in should go ahead either way.
 */
export function stashPendingRecipe(
  recipe: Recipe,
  storage: PendingRecipeStorage = window.sessionStorage,
  now: number = Date.now(),
): boolean {
  try {
    const pending = {
      version: 1,
      savedAt: now,
      recipe: shareRecipeSchema.parse(toShareableRecipe(recipe)),
    };
    storage.setItem(PENDING_RECIPE_KEY, JSON.stringify(pending));
    return true;
  } catch {
    return false;
  }
}

/**
 * Take the stashed recipe back, clearing it whether it is used, corrupt or
 * expired, so it can only be restored once. Null when there is nothing valid
 * to restore.
 */
export function takePendingRecipe(
  storage: PendingRecipeStorage = window.sessionStorage,
  now: number = Date.now(),
): ShareableRecipe | null {
  let raw: string | null;
  try {
    raw = storage.getItem(PENDING_RECIPE_KEY);
    if (raw !== null) storage.removeItem(PENDING_RECIPE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;

  try {
    const pending = pendingRecipeSchema.parse(JSON.parse(raw));
    const age = now - pending.savedAt;
    if (age < 0 || age > PENDING_RECIPE_TTL_MS) return null;
    return pending.recipe;
  } catch {
    return null;
  }
}
