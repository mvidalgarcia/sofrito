"use client";

import { useTranslations } from "next-intl";
import { Check, Share2, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { Recipe, RecipeStatus, SavedRecipeState } from "@/lib/types";
import { COPY_FEEDBACK_DURATION_MS } from "@/lib/constants";
import { scaleIngredientAmount } from "@/lib/scale-ingredient";
import { toShareableRecipe } from "@/lib/recipe-share";
import { ActionButtons } from "./ActionButtons";
import { RecipePhotoImage } from "./RecipePhoto";
import { useEffect, useMemo, useState } from "react";
import { SourceBadge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { RecipeMeta } from "@/components/ui/RecipeMeta";
import { ServingsStepper } from "@/components/ui/ServingsStepper";

/** Tool button for the recipe head: icon-only on phones, labelled from desktop up. */
export const recipeToolClasses = "w-11 px-0 lg:w-auto lg:px-4";

/** One-line disclosure shown above recipes written by the model. */
export function GeneratedNote({ children }: { children: ReactNode }) {
  return (
    <p className="bg-saffron-soft text-body-s text-saffron-ink flex items-start gap-2 rounded-md px-4 py-3">
      <Icon icon={Sparkles} size={16} className="mt-0.5" />
      <span>{children}</span>
    </p>
  );
}

/**
 * Opens the system share sheet on touch devices. False means the caller should copy the link
 * instead: no share sheet here, or the browser refused to open it.
 */
async function shareNatively(data: ShareData): Promise<boolean> {
  if (!navigator.share || !window.matchMedia("(pointer: coarse)").matches) return false;
  try {
    await navigator.share(data);
    return true;
  } catch (e) {
    // The user closing the sheet is not a failure.
    return e instanceof DOMException && e.name === "AbortError";
  }
}

interface RecipeDetailProps {
  recipe: Recipe;
  showShareButton?: boolean;
  savedRecipe?: SavedRecipeState | null;
  onSaved?: (saved: SavedRecipeState) => void;
  /** Extra tools beside Share, e.g. Edit and Delete for the owner. */
  tools?: ReactNode;
  /** Shown between the head and the ingredients (confirmations, notices). */
  notice?: ReactNode;
  /** Small uppercase line above the title. */
  eyebrow?: string;
  /** Show the source badge (only where generated and hand-written recipes mix). */
  showSource?: boolean;
  /** Two-column desktop layout; only on full recipe pages. */
  wide?: boolean;
  headingLevel?: "h1" | "h2";
  /** Replaces the Save / Mark as made buttons (e.g. for signed-out visitors). */
  actions?: ReactNode;
  /** Replaces the read-only photo of the dish (e.g. with the owner's photo editor). */
  photo?: ReactNode;
}

export function RecipeDetail({
  recipe,
  showShareButton = true,
  savedRecipe,
  onSaved,
  tools,
  notice,
  eyebrow,
  showSource = false,
  wide = false,
  headingLevel: Heading = "h1",
  actions,
  photo,
}: RecipeDetailProps) {
  const t = useTranslations();
  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [displayServings, setDisplayServings] = useState(recipe.servings);
  const [status, setStatus] = useState<RecipeStatus | null>(
    savedRecipe?.status ?? recipe.status ?? null,
  );

  useEffect(() => {
    setDisplayServings(recipe.servings);
  }, [recipe.id, recipe.servings]);

  useEffect(() => {
    setStatus(savedRecipe?.status ?? recipe.status ?? null);
  }, [savedRecipe?.status, recipe.status]);

  const scaleFactor = displayServings / recipe.servings;
  const scaledIngredients = useMemo(
    () =>
      recipe.ingredients.map((ing) => ({
        item: ing.item,
        ...scaleIngredientAmount(ing.amount, scaleFactor),
      })),
    [recipe.ingredients, scaleFactor],
  );

  const handleShare = async () => {
    setSharing(true);
    try {
      const res = await fetch("/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toShareableRecipe(recipe)),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      // No locale prefix: each person opens the link in their own language,
      // and it never overwrites their saved language choice.
      const url = `${window.location.origin}/share?id=${data.id}`;
      if (await shareNatively({ title: recipe.name, url })) return;
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), COPY_FEEDBACK_DURATION_MS);
    } catch (e) {
      console.error("Share failed:", e);
    } finally {
      setSharing(false);
    }
  };

  const hasTools = showShareButton || Boolean(tools);
  const hasBadges = Boolean(status) || (showSource && recipe.source);
  const photoContent =
    photo !== undefined ? (
      photo
    ) : recipe.imageUrl ? (
      <RecipePhotoImage url={recipe.imageUrl} name={recipe.name} />
    ) : null;
  // On full recipe pages the photo joins the head: under the buttons on phones, and in a column
  // beside the title on desktop, where most photos (portrait, 3:4) match the head's height.
  const photoInHead = wide && Boolean(photoContent);

  let headLayout =
    "[grid-template-areas:'badges_tools'_'title_title'_'meta_meta'_'actions_actions']";
  if (photoInHead) {
    // The tools move up beside the badges, as on phones, so Save and Mark as made keep one line
    // in the narrower column. The last row takes any height the photo adds, so the title block
    // keeps its spacing.
    headLayout =
      "[grid-template-areas:'badges_tools'_'title_title'_'meta_meta'_'actions_actions'_'photo_photo'] lg:grid-cols-[minmax(0,1fr)_auto_360px] lg:grid-rows-[auto_auto_auto_auto_1fr] lg:gap-y-4 lg:[grid-template-areas:'badges_tools_photo'_'title_title_photo'_'meta_meta_photo'_'actions_actions_photo'_'._._photo']";
  } else if (wide) {
    headLayout +=
      " lg:gap-y-4 lg:[grid-template-areas:'badges_badges'_'title_title'_'meta_meta'_'actions_tools']";
  }

  return (
    <article className="flex flex-col gap-8">
      <div className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-3 ${headLayout}`}>
        <div className="flex flex-wrap items-center gap-2 [grid-area:badges]">
          {eyebrow ? (
            <p className="text-label text-ink-muted font-semibold tracking-[0.08em] uppercase">
              {eyebrow}
            </p>
          ) : null}
          {hasBadges ? (
            <>
              {status ? <StatusBadge status={status} /> : null}
              {showSource && recipe.source ? <SourceBadge source={recipe.source} /> : null}
            </>
          ) : null}
        </div>

        {hasTools ? (
          <div
            className={`-my-2.5 -mr-2.5 flex items-center gap-1 self-center [grid-area:tools] ${
              wide ? (photoInHead ? "lg:-mr-4" : "lg:my-0 lg:-mr-4") : ""
            }`}
          >
            {showShareButton ? (
              <Button
                variant="ghost"
                className={wide ? recipeToolClasses : "w-11 px-0"}
                onClick={handleShare}
                disabled={sharing}
                aria-label={copied ? t("copiedLink") : t("shareRecipe")}
              >
                <Icon icon={copied ? Check : Share2} />
                <span aria-hidden="true" className={wide ? "hidden lg:inline" : "hidden"}>
                  {copied ? t("copiedLink") : t("share")}
                </span>
              </Button>
            ) : null}
            {tools}
          </div>
        ) : null}

        <Heading
          className={`font-display text-display-l tracking-[-0.01em] text-balance [grid-area:title] ${
            wide ? "lg:max-w-[760px] lg:text-[56px] lg:leading-[60px] lg:tracking-[-0.015em]" : ""
          }`}
        >
          {recipe.name}
        </Heading>

        <RecipeMeta
          prepTime={recipe.prepTime}
          cookTime={recipe.cookTime}
          long
          className="text-[15px] [grid-area:meta]"
        />

        {actions !== undefined ? (
          actions ? (
            <div className="pt-1 [grid-area:actions]">{actions}</div>
          ) : null
        ) : (
          <div className="pt-1 [grid-area:actions]">
            <ActionButtons
              recipe={recipe}
              savedRecipe={savedRecipe}
              onSaved={(saved) => {
                setStatus(saved.status);
                onSaved?.(saved);
              }}
            />
          </div>
        )}
        {photoInHead ? (
          <div className="pt-3 [grid-area:photo] lg:pt-0 lg:pl-6">{photoContent}</div>
        ) : null}
      </div>

      {notice}

      {photoInHead ? null : photoContent}

      <div
        className={`flex flex-col gap-8 ${
          wide
            ? "lg:border-line lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-16 lg:border-t lg:pt-10"
            : ""
        }`}
      >
        <section
          className={`flex flex-col gap-4 ${
            wide ? "lg:border-line lg:bg-paper-raised lg:rounded-md lg:border lg:p-6" : ""
          }`}
        >
          <ServingsStepper
            value={displayServings}
            onChange={setDisplayServings}
            withTestIds
            className={`border-line order-first border-y py-3 ${
              wide ? "lg:order-none lg:border-0 lg:py-0" : ""
            }`}
          />
          <h2 className={`font-display text-title ${wide ? "lg:order-first" : ""}`}>
            {t("ingredients")}
          </h2>
          <ul>
            {scaledIngredients.map((ing, i) => {
              const showApproximate = scaleFactor !== 1 && !ing.scaled;
              return (
                <li
                  key={i}
                  className={`border-line grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 border-b py-3 last:border-b-0 ${
                    wide ? "lg:grid-cols-[5.5rem_minmax(0,1fr)]" : ""
                  }`}
                >
                  <span
                    className={`text-[15px] font-semibold tabular-nums ${
                      showApproximate ? "text-ink-muted italic" : "text-ink"
                    }`}
                    title={showApproximate ? t("approximateAmount") : undefined}
                  >
                    {showApproximate ? "~ " : ""}
                    {ing.amount}
                  </span>{" "}
                  <span>{ing.item}</span>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="flex flex-col gap-5 lg:gap-6">
          <h2 className="font-display text-title">{t("steps")}</h2>
          <ol className="flex flex-col gap-6 lg:gap-7">
            {recipe.steps.map((step, i) => (
              <li key={i} className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-baseline gap-3">
                <span className="font-display text-step-number text-tomato lining-nums">
                  {i + 1}
                </span>
                <p className="text-body-l max-w-[60ch]">{step}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </article>
  );
}
