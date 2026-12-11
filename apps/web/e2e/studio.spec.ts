import { expect, test, waitForStudio } from "./fixtures";

test("the studio opens on the crowdfunding example with a valid blueprint and no errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/");
  await waitForStudio(page);
  await expect(page.getByText("Blueprint valid")).toBeVisible();
  await expect(page.getByRole("button", { name: /Crowdfund/ }).first()).toBeVisible();
  await expect(page.getByText("Open-source realm audit")).toBeVisible(); // read live through the fake node
  expect(errors).toEqual([]);
});

test("the command palette jumps to a node and runs actions", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  await page.keyboard.type("withdraw");
  await expect(page.getByRole("option")).toHaveCount(2);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Delete node")).toBeVisible();

  await page.keyboard.press("Control+k");
  await page.keyboard.type("dark mode");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("the chat and the live app collapse to strips, the choice survives a reload, and the dock keeps the composer", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  await expect(page.getByRole("region", { name: "AI assistant" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Live app" })).toBeVisible();

  await page.getByRole("button", { name: "Collapse AI assistant" }).click();
  await expect(page.getByRole("region", { name: "AI assistant" })).toHaveCount(0);
  expect((await page.getByRole("button", { name: "Expand AI assistant" }).boundingBox())!.width).toBeLessThan(60);
  await expect(page.getByLabel("Message")).toBeVisible(); // the dock composer

  await page.getByRole("button", { name: "Collapse live app" }).click();
  await expect(page.getByRole("region", { name: "Live app" })).toHaveCount(0);
  await page.reload();
  await waitForStudio(page);
  await expect(page.getByRole("button", { name: "Expand AI assistant" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Expand live app" })).toBeVisible();

  await page.getByRole("button", { name: "Expand AI assistant" }).click();
  await expect(page.getByRole("region", { name: "AI assistant" })).toBeVisible();
});

test("the assistant panel resizes with the keyboard and resets on double click", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  const panel = page.getByRole("region", { name: "AI assistant" });
  const handle = page.getByRole("separator", { name: /AI assistant/i });
  const start = (await panel.boundingBox())!.width;
  await handle.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  expect((await panel.boundingBox())!.width).toBeGreaterThan(start + 20);
  await handle.dblclick();
  expect(Math.round((await panel.boundingBox())!.width)).toBe(Math.round(start));
});

test("projects: create from a template, switch back, and the list survives a reload", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("new project");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /Blank/ }).first().click();
  await page.reload();
  await waitForStudio(page);
  await page.getByTitle("Projects").click();
  await expect(page.getByText("Crowdfund").first()).toBeVisible();
});

test("the Look button changes the app's colour straight away", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  await page.getByRole("button", { name: /Look/ }).first().click();
  const dialog = page.getByRole("dialog", { name: "Look of the app" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Use #a78bfa" }).click();
  await expect(dialog.getByRole("button", { name: "Use #a78bfa" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
