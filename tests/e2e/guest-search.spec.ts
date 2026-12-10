import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";

const recipe = {
  name: "Tortilla de patatas",
  servings: 2,
  prepTime: "15 min",
  cookTime: "25 min",
  ingredients: [
    { amount: "4", item: "potatoes" },
    { amount: "6", item: "eggs" },
  ],
  steps: ["Fry the potatoes.", "Mix with the eggs and set in the pan."],
};

/** A fresh IP per test, so each one starts with the full anonymous allowance. */
function freshIp() {
  return `test-${randomUUID()}`;
}

/** An empty search fails validation (400) without calling the model, but still counts. */
function search(request: APIRequestContext, url: string, ip: string, signedOut = true) {
  return request.post(url, {
    data: {},
    headers: {
      "x-forwarded-for": ip,
      ...(signedOut ? { "x-e2e-unauthenticated": "true" } : {}),
    },
  });
}

test.describe("Anonymous search rate limit", () => {
  for (const url of ["/api/recipe", "/api/recipes"]) {
    test(`${url} allows 10 signed-out searches per IP, then answers 429`, async ({ request }) => {
      const ip = freshIp();
      for (let i = 0; i < 10; i++) {
        expect((await search(request, url, ip)).status()).toBe(400);
      }

      const limited = await search(request, url, ip);
      expect(limited.status()).toBe(429);
      expect(Number(limited.headers()["retry-after"])).toBeGreaterThan(0);

      // Another visitor is not affected.
      expect((await search(request, url, freshIp())).status()).toBe(400);
    });
  }

  test("signed-in users are not limited", async ({ request }) => {
    const ip = freshIp();
    for (let i = 0; i < 12; i++) {
      expect((await search(request, "/api/recipe", ip, false)).status()).toBe(400);
    }
  });
});

test("signed-out visitors can't create a share", async ({ request }) => {
  const response = await request.post("/api/share", {
    data: { ...recipe, source: "llm" },
    headers: { "x-e2e-unauthenticated": "true" },
  });
  expect(response.status()).toBe(401);
});

test("the server renders the signed-out header, with no menu flashing first", async ({
  request,
}) => {
  const html = await (await request.get("/en")).text();
  expect(html).toContain("Sign in");
  expect(html).not.toContain('aria-label="Menu"');
});

test.describe("Home search (signed out)", () => {
  // The app's service worker would fetch the API itself, bypassing page.route.
  test.use({ serviceWorkers: "block" });

  test("shows the recipe and invites the visitor to sign in to keep it", async ({ page }) => {
    // The E2E server has no auth secret, so the session resolves as signed out.
    await page.route(/\/api\/recipe$/, (route) => route.fulfill({ json: recipe }));
    await page.goto("/en");

    await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      `/en/login?callbackUrl=${encodeURIComponent("/en")}`,
    );
    await expect(page.getByRole("button", { name: "Menu" })).toHaveCount(0);

    await page.getByLabel("Dish").fill("tortilla");
    await page.getByRole("button", { name: "Search" }).click();

    await expect(page.getByRole("heading", { name: recipe.name })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Keep this recipe" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Mark as made" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Share this recipe" })).toHaveCount(0);
  });

  test("explains the limit when the visitor has searched too much", async ({ page }) => {
    await page.route(/\/api\/recipe$/, (route) =>
      route.fulfill({ status: 429, json: { error: "Too many searches", code: "rate_limited" } }),
    );
    await page.goto("/en");

    await page.getByLabel("Dish").fill("tortilla");
    await page.getByRole("button", { name: "Search" }).click();

    await expect(page.getByText("You’ve run a lot of searches in a row.")).toBeVisible();
  });

  test("keeps the recipe across sign-in so it can be saved without searching again", async ({
    page,
  }) => {
    await page.route(/\/api\/recipe$/, (route) => route.fulfill({ json: recipe }));
    await page.goto("/en");

    await page.getByLabel("Dish").fill("tortilla");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByRole("heading", { name: recipe.name })).toBeVisible();

    await page.getByRole("link", { name: "Save to my recipes" }).click();
    await expect(page).toHaveURL(/\/en\/login\?callbackUrl=/);
    const stashed = await page.evaluate(() =>
      window.sessionStorage.getItem("sofrito:pending-recipe"),
    );
    expect(stashed).toContain(recipe.name);

    // Signing in lands back home; the stashed recipe is restored there.
    await page.route(/\/api\/auth\/session/, (route) =>
      route.fulfill({
        json: {
          user: { name: "Marco", email: "marco@sofrito.test" },
          expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        },
      }),
    );
    await page.route(/\/api\/saved-recipes$/, (route) =>
      route.fulfill({
        json: {
          ...recipe,
          id: "saved-1",
          status: "saved",
          locale: "en",
          source: "llm",
          searchQuery: "tortilla",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      }),
    );
    await page.goto("/en");

    await expect(page.getByRole("heading", { name: recipe.name })).toBeVisible();
    await expect(page.getByLabel("Dish")).toHaveCount(0);
    expect(
      await page.evaluate(() => window.sessionStorage.getItem("sofrito:pending-recipe")),
    ).toBeNull();

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeVisible();
  });

  test("ignores and clears a corrupt or expired stashed recipe", async ({ page }) => {
    await page.route(/\/api\/auth\/session/, (route) =>
      route.fulfill({
        json: {
          user: { name: "Marco", email: "marco@sofrito.test" },
          expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        },
      }),
    );
    await page.goto("/en");

    for (const value of [
      "not json",
      JSON.stringify({
        version: 1,
        savedAt: Date.now() - 2 * 60 * 60 * 1000,
        recipe: { ...recipe, locale: "en", source: "llm" },
      }),
    ]) {
      await page.evaluate(
        (pending) => window.sessionStorage.setItem("sofrito:pending-recipe", pending),
        value,
      );
      await page.reload();

      await expect(page.getByLabel("Dish")).toBeVisible();
      await expect(page.getByRole("heading", { name: recipe.name })).toHaveCount(0);
      expect(
        await page.evaluate(() => window.sessionStorage.getItem("sofrito:pending-recipe")),
      ).toBeNull();
    }
  });
});
