import { expect, test, type APIRequestContext } from "@playwright/test";

const recipe = {
  name: "Tortilla de patatas",
  servings: 4,
  prepTime: "15 min",
  cookTime: "25 min",
  ingredients: [
    { amount: "4", item: "potatoes" },
    { amount: "6", item: "eggs" },
  ],
  steps: ["Fry the potatoes.", "Mix with the eggs and set in the pan."],
  source: "manual",
};

async function share(request: APIRequestContext, data: object): Promise<string> {
  const response = await request.post("/api/share", { data });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { id: string }).id;
}

async function readShare(request: APIRequestContext, id: string) {
  const response = await request.get(`/api/share?id=${id}`);
  expect(response.ok()).toBe(true);
  return response.json();
}

test.describe("Share API", () => {
  test("gives each share a random 8-character id", async ({ request }) => {
    const id = await share(request, recipe);

    expect(id).toMatch(/^[0-9A-Za-z]{8}$/);
  });

  test("keeps recipes with the same name apart", async ({ request }) => {
    const other = { ...recipe, steps: ["Skip the onion, as the gods intended."] };

    const firstId = await share(request, recipe);
    const otherId = await share(request, other);

    expect(otherId).not.toBe(firstId);
    expect(await readShare(request, firstId)).toEqual(recipe);
    expect(await readShare(request, otherId)).toEqual(other);
  });

  test("re-sharing after an edit serves the edit and leaves the old link as it was", async ({
    request,
  }) => {
    const edited = { ...recipe, servings: 8 };

    const oldId = await share(request, recipe);
    const newId = await share(request, edited);

    expect(newId).not.toBe(oldId);
    expect(await readShare(request, newId)).toEqual(edited);
    expect(await readShare(request, oldId)).toEqual(recipe);
  });

  test("rejects anything that isn't a recipe", async ({ request }) => {
    const bodies = [null, "a string", [], { ...recipe, servings: "four" }, { name: "Only a name" }];
    for (const data of bodies) {
      const response = await request.post("/api/share", { data: JSON.stringify(data) });
      expect(response.status(), JSON.stringify(data)).toBe(400);
    }
    const notJson = await request.post("/api/share", {
      data: "{not json",
      headers: { "content-type": "application/json" },
    });
    expect(notJson.status()).toBe(400);
  });

  test("stores only the recipe fields", async ({ request }) => {
    const id = await share(request, { ...recipe, id: "abc", status: "made", extra: "<script>" });

    expect(await readShare(request, id)).toEqual(recipe);
  });
});
