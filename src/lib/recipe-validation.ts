import { z } from "zod";

const ingredientSchema = z.object({
  item: z.string().trim().min(1).max(200),
  amount: z.string().trim().min(1).max(100),
});

const recipeFields = z.object({
  name: z.string().trim().min(1).max(200),
  ingredients: z.array(ingredientSchema).min(1).max(100),
  steps: z.array(z.string().trim().min(1).max(2000)).min(1).max(100),
  servings: z.number().int().min(1).max(12),
  prepTime: z.string().trim().max(100),
  cookTime: z.string().trim().max(100),
  searchQuery: z.string().trim().max(500).optional(),
  locale: z.string().trim().max(20).optional(),
  source: z.enum(["llm", "manual"]).optional(),
  status: z.enum(["saved", "made"]),
});

export const createSavedRecipeSchema = recipeFields
  .extend({
    /**
     * A photo to copy into the new recipe, e.g. from a shared recipe. Only photos in our own
     * store are copied; the recipe gets its own file, never this URL.
     */
    imageUrl: z.string().trim().max(2048).optional(),
  })
  .strict();

/**
 * A recipe to share. Anyone can share, so only these fields reach the store; any others (an id,
 * a status) are dropped. `imageUrl` is a photo to copy, as when saving.
 */
export const shareRecipeSchema = recipeFields
  .omit({ status: true })
  .extend({ imageUrl: createSavedRecipeSchema.shape.imageUrl });

/**
 * Recipe shape the LLM must return. Built from the same field rules as saving,
 * so any recipe returned by search can be saved as is.
 */
export const llmRecipeSchema = recipeFields
  .pick({
    name: true,
    ingredients: true,
    steps: true,
    servings: true,
    prepTime: true,
    cookTime: true,
  })
  .extend({
    // Descriptions only: they reach the model through the JSON Schema and
    // repeat the prompt's key rules. Validation is unchanged.
    ingredients: recipeFields.shape.ingredients.describe(
      "Every ingredient the steps use, each with one measure: weighed solids in g or kg, counted items as a count only, spices and small amounts in spoon measures, liquids in ml or l.",
    ),
    steps: recipeFields.shape.steps.describe(
      "Ordered steps. Every step with heat, time or a liquid states the time in minutes, the oven temperature in °C, and the liquid amount.",
    ),
    prepTime: recipeFields.shape.prepTime.describe("Total preparation time, e.g. 15 min"),
    cookTime: recipeFields.shape.cookTime.describe(
      "Total cooking time matching the step times, e.g. 1 h 30 min",
    ),
  });

/** Ingredient search returns an object at the root, as structured outputs require. */
export const llmRecipeListSchema = z.object({
  recipes: z.array(llmRecipeSchema),
});

export const updateSavedRecipeSchema = z
  .object(recipeFields.shape)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");
