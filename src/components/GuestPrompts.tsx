"use client";

import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { Bookmark, LogIn } from "lucide-react";
import { stashPendingRecipe } from "@/lib/pending-recipe";
import type { Recipe } from "@/lib/types";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";

/**
 * Who is looking, and where Sign in should bring them back to (the current page by default).
 * While the session loads, `status` is "loading": hide account-only actions until it settles.
 */
export function useSignIn(callbackPath?: string) {
  const { status } = useSession();
  const pathname = usePathname() ?? "/";
  return {
    status,
    signedIn: status === "authenticated",
    signedOut: status === "unauthenticated",
    signInHref: `/login?callbackUrl=${encodeURIComponent(callbackPath ?? pathname)}`,
  };
}

/** Header link for signed-out visitors, in place of the menu. */
export function SignInButton({ href }: { href: string }) {
  const t = useTranslations();
  return (
    <ButtonLink href={href} variant="ghost">
      <Icon icon={LogIn} />
      {t("signIn")}
    </ButtonLink>
  );
}

/**
 * Shown to signed-out visitors in place of the save buttons. When the recipe
 * only lives in client state (a guest search result), pass it so it is stashed
 * before signing in and restored on the home page afterwards. Shared recipes
 * need no stash: signing in brings the visitor back to the share link.
 */
export function KeepRecipe({ signInHref, recipe }: { signInHref: string; recipe?: Recipe }) {
  const t = useTranslations();
  return (
    <section
      aria-labelledby="keep-recipe-title"
      className="border-line bg-paper-raised flex flex-col gap-3 rounded-md border p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id="keep-recipe-title" className="font-display text-card-title">
          {t("keepRecipeTitle")}
        </h2>
        <p className="text-ink-muted text-[15px] leading-[22px]">{t("keepRecipeText")}</p>
      </div>
      <ButtonLink
        href={signInHref}
        variant="primary"
        className="shrink-0"
        onClick={() => {
          if (recipe) stashPendingRecipe(recipe);
        }}
      >
        <Icon icon={Bookmark} />
        {t("keepRecipeButton")}
      </ButtonLink>
    </section>
  );
}
