import { z } from "zod";
import {
  DEFAULT_LOCALE,
  DEFAULT_SERVINGS,
  MAX_INGREDIENT_LENGTH,
  MAX_INGREDIENTS,
  MAX_QUERY_LENGTH,
  MAX_SERVINGS,
  MIN_SERVINGS,
} from "@/lib/constants";

const locale = z
  .unknown()
  .transform((value): "es" | "en" => (value === "en" || value === "es" ? value : DEFAULT_LOCALE));

const servings = z.number().int().min(MIN_SERVINGS).max(MAX_SERVINGS).default(DEFAULT_SERVINGS);

export const nameSearchRequestSchema = z.object({
  query: z.string().trim().min(1, "Query required").max(MAX_QUERY_LENGTH),
  locale,
  servings,
});

export const ingredientSearchRequestSchema = z.object({
  ingredients: z
    .array(z.string().trim().min(1).max(MAX_INGREDIENT_LENGTH))
    .min(1, "At least one ingredient required")
    .max(MAX_INGREDIENTS),
  locale,
  servings,
});

/** First issue as a readable message for a 400 response. */
export function requestError(error: z.ZodError): string {
  const issue = error.issues[0];
  const field = issue.path.join(".");
  return field ? `Invalid ${field}: ${issue.message}` : issue.message;
}
