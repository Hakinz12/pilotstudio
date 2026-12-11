import { expect, test, waitForStudio } from "./fixtures";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("on a phone every screen fits without sideways scrolling and the menu is reachable", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  expect(await fits()).toBe(true);
  for (const tab of ["AI chat", "Graph", "App", "Code", "Explain", "Realm"]) {
    await page.getByRole("navigation", { name: "Views" }).getByText(tab, { exact: true }).click();
    expect(await fits(), tab).toBe(true);
  }
  await page.getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menuitem", { name: /Share and embed/ })).toBeVisible();
  await expect(page.getByRole("separator")).toHaveCount(0); // no drag handles on touch layouts
});

test("on a phone the Look of the app is in the menu and fits the screen", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: /Look of the app/ }).click();
  const box = await page.getByRole("dialog", { name: "Look of the app" }).boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
});
