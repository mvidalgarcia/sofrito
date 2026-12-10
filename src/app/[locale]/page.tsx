"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { BookOpen, PencilLine } from "lucide-react";
import { generateId } from "@/lib/id";
import { takePendingRecipe } from "@/lib/pending-recipe";
import type { Recipe } from "@/lib/types";
import { NameSearch } from "@/components/NameSearch";
import { IngredientSearch } from "@/components/IngredientSearch";
import { AppShell, BackButton, PageHeader } from "@/components/PageHeader";
import { SignInButton, useSignIn } from "@/components/GuestPrompts";
import { GeneratedNote, RecipeDetail } from "@/components/RecipeDetail";
import { ButtonLink, linkClasses } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";

type SearchMode = "name" | "ingredients";

const segmentClasses =
  "flex min-h-10 cursor-pointer items-center justify-center rounded-full text-button font-semibold text-ink-muted aria-pressed:bg-paper-raised aria-pressed:text-ink aria-pressed:shadow-[0_1px_2px_rgba(43,32,25,0.12)]";

export default function Home() {
  const t = useTranslations();
  const locale = useLocale();
  const [mode, setMode] = useState<SearchMode>("name");
  const [ingredientView, setIngredientView] = useState<"form" | "results" | "recipe">("form");
  const [pendingRecipe, setPendingRecipe] = useState<Recipe | null>(null);
  const restoredPending = useRef(false);
  const showIntro = !pendingRecipe && (mode === "name" || ingredientView === "form");
  const { signedIn, signedOut, signInHref } = useSignIn();

  // A guest who tapped "Keep this recipe" stashed their result before signing
  // in; bring it back once, now that saving is possible. Signed-out visitors
  // keep the stash until it expires, in case they sign in after all.
  useEffect(() => {
    if (!signedIn || restoredPending.current) return;
    restoredPending.current = true;
    const pending = takePendingRecipe();
    if (pending) {
      setPendingRecipe({
        ...pending,
        id: generateId(pending.name),
        locale: pending.locale ?? locale,
      });
    }
  }, [signedIn, locale]);

  return (
    <AppShell
      header={<PageHeader guest={signedOut ? <SignInButton href={signInHref} /> : undefined} />}
    >
      {showIntro ? (
        <>
          <div className="flex flex-col gap-3 pt-2">
            <h1 className="font-display text-display-xl tracking-[-0.01em] text-balance">
              {t.rich("masthead", {
                swash: (chunks) => <span className="swash">{chunks}</span>,
              })}
            </h1>
            <p className="text-ink-muted">{t("lede")}</p>
          </div>

          <div
            role="group"
            aria-label={t("searchModeLabel")}
            className="bg-paper-sunk grid grid-cols-2 gap-1 rounded-full p-1"
          >
            <button
              type="button"
              className={segmentClasses}
              aria-pressed={mode === "name"}
              onClick={() => setMode("name")}
            >
              {t("searchByName")}
            </button>
            <button
              type="button"
              className={segmentClasses}
              aria-pressed={mode === "ingredients"}
              onClick={() => setMode("ingredients")}
            >
              {t("searchByIngredients")}
            </button>
          </div>
        </>
      ) : null}

      {pendingRecipe ? (
        <div className="flex flex-col gap-6">
          <div className="-ml-3 flex items-center gap-1">
            <BackButton onClick={() => setPendingRecipe(null)} />
            <button
              type="button"
              onClick={() => setPendingRecipe(null)}
              className={`${linkClasses} cursor-pointer`}
            >
              {t("notNow")}
            </button>
          </div>
          <GeneratedNote>{t("generatedNote")}</GeneratedNote>
          <RecipeDetail recipe={pendingRecipe} />
        </div>
      ) : mode === "name" ? (
        <NameSearch />
      ) : (
        <IngredientSearch onViewChange={setIngredientView} />
      )}

      {showIntro ? (
        <div className="border-line mt-auto flex justify-between gap-2 border-t pt-3">
          <ButtonLink href="/recipes" variant="ghost" className="-ml-2 px-2">
            <Icon icon={BookOpen} />
            {t("navMyRecipes")}
          </ButtonLink>
          <ButtonLink href="/recipe/new" variant="ghost" className="-mr-2 px-2">
            <Icon icon={PencilLine} />
            {t("navWrite")}
          </ButtonLink>
        </div>
      ) : null}
    </AppShell>
  );
}
