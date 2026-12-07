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
  await page.keyboard.type("withdr");
  await expect(page.getByRole("option")).toHaveCount(2);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Delete node")).toBeVisible();

  await page.keyboard.press("Control+k");
  await page.keyboard.type("light mode");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("panels resize with the keyboard, reset on double click, and keep their size after a reload", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  const tree = page.locator("aside[aria-label=Project]");
  const handle = page.getByRole("separator", { name: /structure panel/i });
  const start = (await tree.boundingBox())!.width;
  await handle.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  expect((await tree.boundingBox())!.width).toBeGreaterThan(start + 20);
  await page.reload();
  await waitForStudio(page);
  expect((await tree.boundingBox())!.width).toBeGreaterThan(start + 20);
  await page.getByRole("separator", { name: /structure panel/i }).dblclick();
  expect(Math.round((await tree.boundingBox())!.width)).toBe(Math.round(start));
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
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await expect(page.getByText("Crowdfund").first()).toBeVisible();
});
