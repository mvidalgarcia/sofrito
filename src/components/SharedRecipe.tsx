"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Recipe } from "@/lib/types";
import { generateId } from "@/lib/id";
import { toShareableRecipe } from "@/lib/recipe-share";
import { RecipeDetail } from "@/components/RecipeDetail";
import { KeepRecipe, SignInButton, useSignIn } from "@/components/GuestPrompts";
import { AppShell, PageHeader } from "@/components/PageHeader";
import { RecipeNotFound } from "@/components/RecipeStates";
import { PageLoading } from "@/components/ui/States";

export function SharedRecipe() {
  const t = useTranslations();
  const locale = useLocale();
  const searchParams = useSearchParams();
  const id = searchParams.get("id");
  const pathname = usePathname();
  const query = searchParams.toString();
  // Bring the visitor straight back to this recipe after signing in.
  const { signedIn, signedOut, signInHref } = useSignIn(query ? `${pathname}?${query}` : pathname);
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!id) {
      setLoading(false);
      setError(true);
      return;
    }

    fetch(`/api/share?id=${id}`)
      .then((res) => {
        if (!res.ok) throw new Error("Not found");
        return res.json();
      })
      .then((data) => {
        const shared = toShareableRecipe({ ...data, locale });
        setRecipe({ ...shared, id: generateId(data.name) });
        setLoading(false);
      })
      .catch(() => {
        setError(true);
        setLoading(false);
      });
  }, [id, locale]);

  return (
    <AppShell
      wide
      header={
        <PageHeader wide guest={signedOut ? <SignInButton href={signInHref} /> : undefined} />
      }
    >
      {loading ? (
        <PageLoading label={t("loadingRecipe")} />
      ) : error || !recipe ? (
        <RecipeNotFound />
      ) : (
        <RecipeDetail
          recipe={recipe}
          wide
          showShareButton={false}
          eyebrow={t("sharedWithYou")}
          // Hide the save buttons until we know who's looking; guests get the sign-in box.
          actions={signedIn ? undefined : null}
          notice={signedOut ? <KeepRecipe signInHref={signInHref} /> : undefined}
        />
      )}
    </AppShell>
  );
}
