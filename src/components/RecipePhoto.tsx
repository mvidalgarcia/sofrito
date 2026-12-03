"use client";

import { useTranslations } from "next-intl";
import { ImagePlus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import type { SavedRecipe } from "@/lib/types";
import { deleteRecipePhoto, uploadRecipePhoto } from "@/lib/recipe-api";
import { PhotoDecodeError, resizePhoto } from "@/lib/resize-photo";
import { Button } from "@/components/ui/Button";
import { FieldError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Spinner } from "@/components/ui/States";

/** The photo of the cooked dish, as shown on the recipe and share pages. */
export function RecipePhotoImage({ url, name }: { url: string; name: string }) {
  const t = useTranslations();
  return (
    // eslint-disable-next-line @next/next/no-img-element -- Photos are already resized to ≤1600px JPEG on upload; next/image would only spend the Hobby plan's image optimisation quota.
    <img
      src={url}
      alt={t("recipePhotoAlt", { name })}
      className="border-line bg-paper-sunk h-auto max-h-[min(75vh,600px)] w-full rounded-md border object-cover lg:max-h-[480px]"
    />
  );
}

type PhotoError = "photoUploadError" | "photoDecodeError" | "photoRemoveError";

interface RecipePhotoEditorProps {
  recipeId: string;
  name: string;
  imageUrl?: string;
  /** Invite the cook to add a photo, e.g. right after "Mark as made". */
  prompt?: boolean;
  onDismissPrompt?: () => void;
  onChange: (recipe: SavedRecipe) => void;
}

/**
 * Adds, replaces and removes a recipe's photo. A plain file input: on phones it already offers
 * the camera and the photo library, on desktop it opens the file picker.
 */
export function RecipePhotoEditor({
  recipeId,
  name,
  imageUrl,
  prompt = false,
  onDismissPrompt,
  onChange,
}: RecipePhotoEditorProps) {
  const t = useTranslations();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState<PhotoError | null>(null);

  const choosePhoto = () => input.current?.click();

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy("upload");
    setError(null);
    try {
      onChange(await uploadRecipePhoto(recipeId, await resizePhoto(file)));
    } catch (e) {
      setError(e instanceof PhotoDecodeError ? "photoDecodeError" : "photoUploadError");
    } finally {
      setBusy(null);
      // Choosing the same file again should upload it again.
      if (input.current) input.current.value = "";
    }
  };

  const handleRemove = async () => {
    setBusy("remove");
    setError(null);
    try {
      onChange(await deleteRecipePhoto(recipeId));
    } catch {
      setError("photoRemoveError");
    } finally {
      setBusy(null);
    }
  };

  const fileInput = (
    <input
      ref={input}
      type="file"
      accept="image/*"
      hidden
      data-testid="recipe-photo-input"
      onChange={(event) => handleFile(event.target.files?.[0])}
    />
  );
  const uploadLabel = busy === "upload" ? t("photoUploading") : null;
  const errorMessage = error ? <FieldError>{t(error)}</FieldError> : null;

  if (imageUrl) {
    return (
      <section className="flex flex-col gap-3" aria-busy={busy !== null}>
        <RecipePhotoImage url={imageUrl} name={name} />
        <div className="-ml-4 flex flex-wrap gap-1">
          <Button variant="ghost" onClick={choosePhoto} disabled={busy !== null}>
            {busy === "upload" ? <Spinner /> : <Icon icon={ImagePlus} />}
            {uploadLabel ?? t("replacePhoto")}
          </Button>
          <Button
            variant="ghost"
            className="text-ink-muted"
            onClick={handleRemove}
            disabled={busy !== null}
          >
            {busy === "remove" ? <Spinner /> : <Icon icon={Trash2} />}
            {t("removePhoto")}
          </Button>
        </div>
        {errorMessage}
        {fileInput}
      </section>
    );
  }

  if (prompt) {
    return (
      <section
        aria-labelledby="photo-prompt-title"
        className="border-tomato-soft bg-paper-raised flex flex-col gap-4 rounded-md border p-5"
      >
        <div className="flex flex-col gap-1">
          <h2 id="photo-prompt-title" className="font-display text-card-title">
            {t("photoPromptTitle")}
          </h2>
          <p className="text-ink-muted text-[15px] leading-[22px]">{t("photoPromptText")}</p>
          {errorMessage}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onDismissPrompt} disabled={busy !== null}>
            {t("notNow")}
          </Button>
          <Button variant="primary" onClick={choosePhoto} disabled={busy !== null}>
            {busy === "upload" ? <Spinner /> : <Icon icon={ImagePlus} />}
            {uploadLabel ?? t("addPhoto")}
          </Button>
        </div>
        {fileInput}
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-2">
      <Button
        block
        className="border-line-strong text-ink-muted min-h-16 border-dashed bg-transparent lg:min-h-40"
        onClick={choosePhoto}
        disabled={busy !== null}
      >
        {busy === "upload" ? <Spinner /> : <Icon icon={ImagePlus} />}
        {uploadLabel ?? t("addDishPhoto")}
      </Button>
      {errorMessage}
      {fileInput}
    </section>
  );
}
