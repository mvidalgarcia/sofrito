import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import sharp from "sharp";

const recipePayload = {
  name: "Pisto manchego",
  ingredients: [{ item: "courgette", amount: "2" }],
  steps: ["Fry the vegetables slowly."],
  servings: 4,
  prepTime: "15 min",
  cookTime: "45 min",
  source: "manual",
  status: "saved",
} as const;

const OTHER_USER = { "x-e2e-user-email": "friend@sofrito.test" };

interface SavedRecipe {
  id: string;
  name: string;
  imageUrl?: string;
}

/**
 * A JPEG drawn in the browser. `busy` scatters shapes and grain over it so it compresses like a
 * real photo: the hard case for the link-preview card. `exif` adds an EXIF block, as phone
 * cameras write (with the GPS position) into photos.
 */
async function makeJpeg(
  page: Page,
  { width = 64, height = 48, busy = false, exif = false } = {},
): Promise<Buffer> {
  const base64 = await page.evaluate(
    ({ width, height, busy }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d")!;
      const gradient = context.createLinearGradient(0, 0, width, height);
      gradient.addColorStop(0, "#c8553d");
      gradient.addColorStop(1, "#f2d0a4");
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, height);
      if (busy) {
        const colours = ["#f4e3b2", "#8a9a5b", "#b23a2a", "#ffffff66"];
        for (let i = 0; i < 400; i++) {
          context.fillStyle = colours[i % colours.length];
          context.beginPath();
          context.arc(Math.random() * width, Math.random() * height, 10 + Math.random() * 50, 0, 7);
          context.fill();
        }
        const image = context.getImageData(0, 0, width, height);
        for (let i = 0; i < image.data.length; i += 4) {
          const grain = (Math.random() - 0.5) * 24;
          for (let c = 0; c < 3; c++) image.data[i + c] += grain;
        }
        context.putImageData(image, 0, 0);
      }
      return canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
    },
    { width, height, busy },
  );
  const jpeg = Buffer.from(base64, "base64");
  if (!exif) return jpeg;

  // APP1 "Exif" segment with an empty big-endian TIFF directory, right after the SOI marker.
  const payload = Buffer.concat([
    Buffer.from("Exif\0\0", "binary"),
    Buffer.from([0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0, 0, 0, 0]),
  ]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(payload.length + 2);
  return Buffer.concat([
    jpeg.subarray(0, 2),
    Buffer.from([0xff, 0xe1]),
    length,
    payload,
    jpeg.subarray(2),
  ]);
}

async function createRecipe(request: APIRequestContext, data: object = recipePayload) {
  const response = await request.post("/api/saved-recipes", { data });
  expect(response.status()).toBe(201);
  return (await response.json()) as SavedRecipe;
}

async function uploadPhoto(request: APIRequestContext, id: string, jpeg: Buffer) {
  const response = await request.put(`/api/saved-recipes/${id}/photo`, {
    headers: { "Content-Type": "image/jpeg" },
    data: jpeg,
  });
  expect(response.status()).toBe(200);
  return (await response.json()) as SavedRecipe;
}

async function share(request: APIRequestContext, data: object): Promise<string> {
  const response = await request.post("/api/share", { data });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { id: string }).id;
}

async function readShare(request: APIRequestContext, id: string) {
  return (await (await request.get(`/api/share?id=${id}`)).json()) as SavedRecipe;
}

async function photoStatus(request: APIRequestContext, url: string | undefined) {
  expect(url).toBeTruthy();
  return (await request.get(url!)).status();
}

test.beforeEach(async ({ request }) => {
  expect((await request.delete("/api/test/recipes")).status()).toBe(204);
});

test.describe("Recipe photo API", () => {
  test("stores the photo under the recipe and serves the same bytes", async ({ page, request }) => {
    const recipe = await createRecipe(request);
    const jpeg = await makeJpeg(page);

    const updated = await uploadPhoto(request, recipe.id, jpeg);

    expect(updated.imageUrl).toMatch(new RegExp(`^/api/test/photos/recipes/${recipe.id}/photo-`));
    const served = await request.get(updated.imageUrl!);
    expect(served.headers()["content-type"]).toBe("image/jpeg");
    expect((await served.body()).equals(jpeg)).toBe(true);
  });

  test("rejects anything but a JPEG, and oversized files", async ({ request }) => {
    const recipe = await createRecipe(request);

    const png = await request.put(`/api/saved-recipes/${recipe.id}/photo`, {
      headers: { "Content-Type": "image/jpeg" },
      data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    });
    expect(png.status()).toBe(415);

    const huge = Buffer.alloc(4 * 1024 * 1024 + 1);
    huge.set([0xff, 0xd8, 0xff]);
    const tooLarge = await request.put(`/api/saved-recipes/${recipe.id}/photo`, {
      headers: { "Content-Type": "image/jpeg" },
      data: huge,
    });
    expect(tooLarge.status()).toBe(413);
  });

  test("only the owner can change the photo", async ({ page, request }) => {
    const recipe = await createRecipe(request);
    const jpeg = await makeJpeg(page);

    const stranger = await request.put(`/api/saved-recipes/${recipe.id}/photo`, {
      headers: { "Content-Type": "image/jpeg", ...OTHER_USER },
      data: jpeg,
    });
    expect(stranger.status()).toBe(404);

    const signedOut = await request.put(`/api/saved-recipes/${recipe.id}/photo`, {
      headers: { "Content-Type": "image/jpeg", "x-e2e-unauthenticated": "true" },
      data: jpeg,
    });
    expect(signedOut.status()).toBe(401);
  });

  test("replacing, removing or deleting the recipe deletes the old file", async ({
    page,
    request,
  }) => {
    const recipe = await createRecipe(request);
    const first = await uploadPhoto(request, recipe.id, await makeJpeg(page));
    const second = await uploadPhoto(request, recipe.id, await makeJpeg(page, { width: 32 }));

    expect(second.imageUrl).not.toBe(first.imageUrl);
    expect(await photoStatus(request, first.imageUrl)).toBe(404);
    expect(await photoStatus(request, second.imageUrl)).toBe(200);

    const removed = await request.delete(`/api/saved-recipes/${recipe.id}/photo`);
    expect(removed.ok()).toBe(true);
    expect(((await removed.json()) as SavedRecipe).imageUrl).toBeUndefined();
    expect(await photoStatus(request, second.imageUrl)).toBe(404);

    const third = await uploadPhoto(request, recipe.id, await makeJpeg(page));
    expect((await request.delete(`/api/saved-recipes/${recipe.id}`)).status()).toBe(204);
    expect(await photoStatus(request, third.imageUrl)).toBe(404);
  });

  test("a share keeps its own copy after the owner removes the photo", async ({
    page,
    request,
  }) => {
    const recipe = await createRecipe(request);
    const withPhoto = await uploadPhoto(request, recipe.id, await makeJpeg(page));

    const shared = await readShare(request, await share(request, withPhoto));

    expect(shared.imageUrl).toMatch(/^\/api\/test\/photos\/shares\/photo-/);
    expect(shared.imageUrl).not.toBe(withPhoto.imageUrl);
    await request.delete(`/api/saved-recipes/${recipe.id}/photo`);
    expect(await photoStatus(request, shared.imageUrl)).toBe(200);
  });

  test("saving a shared recipe gives the new recipe its own copy", async ({ page, request }) => {
    const recipe = await createRecipe(request);
    const withPhoto = await uploadPhoto(request, recipe.id, await makeJpeg(page));
    const shared = await readShare(request, await share(request, withPhoto));

    const response = await request.post("/api/saved-recipes", {
      headers: OTHER_USER,
      data: { ...recipePayload, imageUrl: shared.imageUrl },
    });
    expect(response.status()).toBe(201);
    const saved = (await response.json()) as SavedRecipe;

    expect(saved.imageUrl).toMatch(new RegExp(`^/api/test/photos/recipes/${saved.id}/photo-`));
    expect(await photoStatus(request, saved.imageUrl)).toBe(200);
  });

  test("never copies or keeps photos from outside our store", async ({ request }) => {
    const foreign = "https://example.com/photo.jpg";

    const shared = await readShare(
      request,
      await share(request, { ...recipePayload, imageUrl: foreign }),
    );
    expect(shared.imageUrl).toBeUndefined();

    const saved = await createRecipe(request, { ...recipePayload, imageUrl: foreign });
    expect(saved.imageUrl).toBeUndefined();

    const patched = await request.patch(`/api/saved-recipes/${saved.id}`, {
      data: { imageUrl: foreign },
    });
    expect(patched.status()).toBe(400);
  });
});

test.describe("Recipe photo UI", () => {
  // The app's service worker would fetch API routes itself, bypassing Playwright.
  test.use({ serviceWorkers: "block" });

  test("adds a resized photo without its EXIF data, then removes it", async ({ page, request }) => {
    const recipe = await createRecipe(request);
    const original = await makeJpeg(page, { width: 2000, height: 1000, exif: true });
    expect(original.includes("Exif")).toBe(true);

    await page.goto(`/en/recipe?id=${recipe.id}`);
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Add a photo of your dish" }).click();
    await (await chooser).setFiles({ name: "dish.jpg", mimeType: "image/jpeg", buffer: original });

    const photo = page.getByRole("img", { name: `Photo of ${recipe.name}` });
    await expect(photo).toBeVisible();
    await expect(photo).toHaveJSProperty("naturalWidth", 1600);
    await expect(photo).toHaveJSProperty("naturalHeight", 800);

    const stored = await (await request.get((await photo.getAttribute("src"))!)).body();
    expect(stored.includes("Exif")).toBe(false);

    await page.getByRole("button", { name: "Remove photo" }).click();
    await expect(photo).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add a photo of your dish" })).toBeVisible();
  });

  test("invites a photo after marking the recipe as made", async ({ page, request }) => {
    const recipe = await createRecipe(request);
    await page.goto(`/en/recipe?id=${recipe.id}`);

    await page.getByRole("button", { name: "Mark as made" }).click();
    const prompt = page.getByRole("heading", { name: "Cooked it?" });
    await expect(prompt).toBeVisible();

    await page.getByRole("button", { name: "Not now" }).click();
    await expect(prompt).toHaveCount(0);
  });

  test("shows the photo to signed-out visitors of a share", async ({ page, request }) => {
    const recipe = await createRecipe(request);
    const withPhoto = await uploadPhoto(request, recipe.id, await makeJpeg(page));
    const id = await share(request, withPhoto);

    await page.goto(`/en/share?id=${id}`);

    await expect(page.getByRole("img", { name: `Photo of ${recipe.name}` })).toBeVisible();
  });
});

test.describe("Link preview with a photo", () => {
  async function card(request: APIRequestContext, id: string) {
    const response = await request.get(`/api/og?id=${id}&locale=en`);
    expect(response.status()).toBe(200);
    const body = await response.body();
    const { width, height, format } = await sharp(body).metadata();
    expect([width, height]).toEqual([1200, 630]);
    return { body, format, contentType: response.headers()["content-type"] };
  }

  test("draws the dish photo as a JPEG within the preview size budget", async ({
    page,
    request,
  }) => {
    const recipe = await createRecipe(request);
    const photo = await makeJpeg(page, { width: 1600, height: 1200, busy: true });
    const withPhoto = await uploadPhoto(request, recipe.id, photo);

    const photoCard = await card(request, await share(request, withPhoto));
    const textCard = await card(request, await share(request, recipePayload));

    expect([photoCard.contentType, photoCard.format]).toEqual(["image/jpeg", "jpeg"]);
    expect(photoCard.body.byteLength).toBeLessThan(600 * 1024);
    // Without a photo the card stays the crisp PNG it was.
    expect([textCard.contentType, textCard.format]).toEqual(["image/png", "png"]);
  });

  test("falls back to the text card when the photo can't be loaded", async ({ page, request }) => {
    const recipe = await createRecipe(request);
    const withPhoto = await uploadPhoto(request, recipe.id, await makeJpeg(page));
    const id = await share(request, withPhoto);
    const { imageUrl } = await readShare(request, id);

    // The share's copy is gone, as after a store hiccup or an expired file.
    expect((await request.delete(imageUrl!)).status()).toBe(204);

    const preview = await card(request, id);
    expect([preview.contentType, preview.format]).toEqual(["image/png", "png"]);
  });

  test("falls back to the text card when the photo doesn't decode", async ({ request }) => {
    const recipe = await createRecipe(request);
    // Starts like a JPEG, so the upload accepts it, but the rest is garbage.
    const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(512, 7)]);
    const withPhoto = await uploadPhoto(request, recipe.id, broken);

    const preview = await card(request, await share(request, withPhoto));
    expect([preview.contentType, preview.format]).toEqual(["image/png", "png"]);
  });
});
