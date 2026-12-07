import { expect, test, waitForStudio } from "./fixtures";

const proposal = {
  summary: "Add an About page",
  changes: ["Add page About (/about)"],
  warnings: [],
  patch: { ops: [{ op: "createNode", ref: "$about", type: "page", name: "About", props: { route: "/about", title: "About" } }] },
};

test("an AI proposal is previewed on the graph, applied on approval, and can be undone", async ({ page }) => {
  await page.route("**/api/assistant", (route) => route.fulfill({ json: { ok: true, text: "Adding it.", history: [], proposal } }));
  await page.goto("/");
  await waitForStudio(page);
  await page.getByLabel("Message").fill("add an about page");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Proposed change: Add an About page")).toBeVisible();
  await expect(page.locator("[data-ghost=added]")).toHaveCount(1);
  await expect(page.getByText(/Previewing a proposed change/)).toBeVisible();
  await expect(page.locator("aside[aria-label=Project]").getByText("About", { exact: true })).toHaveCount(0); // not applied yet

  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.locator("[data-ghost]")).toHaveCount(0);
  await expect(page.locator("aside[aria-label=Project]").getByText("About", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("aside[aria-label=Project]").getByText("About", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Control+Shift+Z");
  await expect(page.locator("aside[aria-label=Project]").getByText("About", { exact: true })).toBeVisible();
});

test("rejecting a proposal changes nothing", async ({ page }) => {
  await page.route("**/api/assistant", (route) => route.fulfill({ json: { ok: true, text: "ok", history: [], proposal } }));
  await page.goto("/");
  await waitForStudio(page);
  await page.getByLabel("Message").fill("x");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: "Reject" }).click();
  await expect(page.locator("[data-ghost]")).toHaveCount(0);
  await expect(page.locator("aside[aria-label=Project]").getByText("About", { exact: true })).toHaveCount(0);
});

test("a missing AI service shows a readable error, not a crash", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  await page.getByLabel("Message").fill("hello");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("alert")).toContainText("isn't set up");
});

test("the guided demo works without calling the AI", async ({ page, fakes }) => {
  await page.goto("/");
  await waitForStudio(page);
  await page.getByRole("button", { name: /Play the guided demo/ }).click();
  for (let step = 0; step < 3; step++) {
    await page.getByRole("button", { name: "Apply" }).click();
    if (step < 2) await page.getByRole("button", { name: "Next demo step" }).click();
  }
  await expect(page.getByText("That's the tour")).toBeVisible();
  await expect(page.locator("aside[aria-label=Project]").getByText("About", { exact: true })).toBeVisible();
  expect(fakes.ai.calls).toBe(0);
});
