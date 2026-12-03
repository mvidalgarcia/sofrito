export interface Ingredient {
  item: string;
  amount: string;
}

export interface Recipe {
  id: string;
  name: string;
  ingredients: Ingredient[];
  steps: string[];
  servings: number;
  prepTime: string;
  cookTime: string;
  searchQuery?: string;
  createdAt?: string;
  status?: RecipeStatus;
  locale?: string;
  source?: "llm" | "manual";
  /** Photo of the cooked dish. Set only by the server, never taken from a client as is. */
  imageUrl?: string;
}

export type RecipeStatus = "saved" | "made";

export type SavedRecipe = Recipe & {
  status: RecipeStatus;
  createdAt: string;
  updatedAt: string;
};

export type SavedRecipeState = Pick<SavedRecipe, "id" | "status">;

export type CreateSavedRecipe = Omit<Recipe, "id" | "status" | "createdAt"> & {
  status: RecipeStatus;
};

export type UpdateSavedRecipe = Partial<Omit<CreateSavedRecipe, "imageUrl">>;

/** What the server may change: also the photo, which null removes. */
export type RepositoryRecipeUpdate = UpdateSavedRecipe & { imageUrl?: string | null };
