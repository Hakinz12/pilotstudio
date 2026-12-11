import { expect, test, waitForStudio } from "./fixtures";

const fixProposal = {
  summary: "Remove the Send GNOT amount",
  changes: ["Change realm action Contribute"],
  warnings: [],
  patch: { ops: [{ op: "createNode", ref: "$p", type: "page", name: "Fixed", props: { route: "/fixed", title: "Fixed" } }] },
};

test("a failed transaction lands in Problems with a plain meaning, and Ask AI to fix opens a fix session", async ({ page }) => {
  let message = "";
  await page.route("**/api/assistant", async (route) => {
    message = JSON.parse(route.request().postData() ?? "{}").message;
    await route.fulfill({ json: { ok: true, text: "Removing it.", history: [], proposal: fixProposal } });
  });
  await page.goto("/");
  await waitForStudio(page);
  await page.getByRole("button", { name: /^Problems/ }).click();
  await expect(page.getByText("Nothing has gone wrong")).toBeVisible();
  await page.getByRole("button", { name: "Close problems" }).click();

  await page.evaluate(() => {
    (window as unknown as { adena: { DoContract: () => Promise<unknown> } }).adena.DoContract = async () => ({ status: "failure", message: "ERROR: /vm.UnobservedSendError: msg:0,success:false" });
  });
  const live = page.getByRole("region", { name: "Live app" });
  await live.getByRole("button", { name: "Connect Adena" }).click();
  await live.getByRole("button", { name: "Open" }).nth(1).click();
  await live.getByLabel(/Amount/).fill("1");
  await live.getByRole("button", { name: "Contribute", exact: true }).click();
  await page.getByRole("button", { name: "Continue to wallet" }).click();

  await page.getByRole("button", { name: /^Problems/ }).click();
  const drawer = page.getByRole("complementary", { name: "Problems" });
  await expect(drawer.getByText("GNOT sent to an action that takes no payment")).toBeVisible();
  await drawer.getByRole("button", { name: "Ask AI to fix" }).first().click();

  await expect(page.getByTestId("fix-session")).toBeVisible();
  await expect(page.getByText("Proposed change: Remove the Send GNOT amount")).toBeVisible();
  expect(message).toContain("UnobservedSendError");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Applied.")).toBeVisible();
});

test("a problem the app cannot fix explains itself and offers Try again instead", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  await page.evaluate(() => {
    (window as unknown as { adena: { DoContract: () => Promise<unknown> } }).adena.DoContract = async () => ({ status: "failure", message: "ERROR: /std.InvalidPubKeyError" });
  });
  const live = page.getByRole("region", { name: "Live app" });
  await live.getByRole("button", { name: "Connect Adena" }).click();
  await live.getByRole("button", { name: "Open" }).nth(1).click();
  await live.getByLabel(/Amount/).fill("1");
  await live.getByRole("button", { name: "Contribute", exact: true }).click();
  await page.getByRole("button", { name: "Continue to wallet" }).click();
  await page.getByRole("button", { name: /^Problems/ }).click();
  const drawer = page.getByRole("complementary", { name: "Problems" });
  await expect(drawer.getByText("The wallet has no GNOT on this network")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Ask AI to fix" })).toHaveCount(0);
  await expect(drawer.getByRole("button", { name: "Try again" })).toBeVisible();
});
