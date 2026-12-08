import { expect, test, waitForStudio } from "./fixtures";

test("share dialog gives a link and an embed snippet that renders the app inside another page", async ({ page, context }) => {
  await page.goto("/");
  await waitForStudio(page);
  await page.getByRole("button", { name: "Share" }).click();
  const snippet = await page.getByLabel("Embed in a web page").inputValue();
  expect(snippet).toContain("<iframe");
  expect(snippet).toContain("?embed=1#bp=");

  const host = await context.newPage();
  await host.route("**/rpc", (r) => r.fulfill({ status: 500, body: "{}" }));
  await host.setContent(`<h1>Host site</h1>${snippet}`);
  const frame = host.frameLocator("iframe");
  await expect(frame.getByText("Built with")).toBeVisible();
  await expect(frame.getByText("Crowdfund").first()).toBeVisible();
  await expect(frame.locator("main > header")).toHaveCount(0);
});

const openTavernMeetup = async (page: import("@playwright/test").Page, context: import("@playwright/test").BrowserContext) => {
  await page.goto("/");
  await waitForStudio(page);
  await page.getByRole("button", { name: "Share" }).click();
  const url = await page.getByLabel("App link").inputValue();
  const app = await context.newPage();
  await app.goto(url);
  await expect(app.getByText("Open-source realm audit")).toBeVisible(); // campaigns read through the fake node
  await app.getByRole("button", { name: "Connect Adena" }).click();
  await expect(app.getByText("g1ftlys…qmyw")).toBeVisible();
  await app.getByRole("button", { name: "Open" }).nth(1).click();
  await expect(app.getByText("Tavern meetup")).toBeVisible();
  return app;
};

test("the finished app lists live campaigns and sends a Contribute call with the right amount through the wallet", async ({ page, context }) => {
  const app = await openTavernMeetup(page, context);
  await app.getByLabel(/Amount/).fill("1");
  await app.getByRole("button", { name: "Contribute", exact: true }).click();
  await app.getByRole("button", { name: "Continue to wallet" }).click();
  await expect(app.getByText("Contribute succeeded.")).toBeVisible();
  await expect(app.getByText("ABC123DEF456…")).toBeVisible();
  const sent = JSON.stringify(await app.evaluate(() => (window as unknown as { __wallet: { calls: unknown[] } }).__wallet.calls));
  expect(sent).toContain("Contribute");
  expect(sent).toContain("1000000ugnot");
});

test("Adena is switched to Onyx before a transaction is sent", async ({ page, context }) => {
  await page.goto("/");
  await waitForStudio(page);
  await page.getByRole("button", { name: "Share" }).click();
  const url = await page.getByLabel("App link").inputValue();
  const app = await context.newPage();
  await app.addInitScript(() => { setTimeout(() => { const w = (window as unknown as { __wallet?: { network: string } }).__wallet; if (w) w.network = "test-other"; }, 0); });
  await app.goto(url);
  await app.getByRole("button", { name: /Connect/ }).first().click();
  await expect.poll(() => app.evaluate(() => (window as unknown as { __wallet: { network: string } }).__wallet.network)).toBe("onyx-1");
});

test("an unfunded account gets a plain explanation instead of a raw chain error", async ({ page, context }) => {
  const app = await openTavernMeetup(page, context);
  await app.evaluate(() => {
    (window as unknown as { adena: { DoContract: () => Promise<unknown> } }).adena.DoContract = async () => ({ status: "failure", message: "ERROR: /std.InvalidPubKeyError" });
  });
  await app.getByLabel(/Amount/).fill("1");
  await app.getByRole("button", { name: "Contribute", exact: true }).click();
  await app.getByRole("button", { name: "Continue to wallet" }).click();
  await expect(app.getByText(/no GNOT on the Onyx testnet/)).toBeVisible();
});

test("a transaction shows what it will do first, and Cancel sends nothing", async ({ page, context }) => {
  const app = await openTavernMeetup(page, context);
  await app.getByLabel(/Amount/).fill("1");
  await app.getByRole("button", { name: "Contribute", exact: true }).click();
  const dialog = app.getByRole("dialog", { name: "Confirm transaction" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Contribute")).toBeVisible();
  await expect(dialog.getByText("1 GNOT")).toBeVisible();
  await expect(dialog.getByText("onyx-1")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(app.getByText("Cancelled. Nothing was sent.")).toBeVisible();
  const calls = await app.evaluate(() => (window as unknown as { __wallet: { calls: unknown[] } }).__wallet.calls.length);
  expect(calls).toBe(0);
});

test("the project's own realm shows no unfamiliar-realm warning", async ({ page, context }) => {
  const app = await openTavernMeetup(page, context);
  await app.evaluate(() => localStorage.removeItem("pilotstudio.trustedRealms.v1"));
  // The demo realm is the project's own, so no warning is shown for it.
  await app.getByLabel(/Amount/).fill("1");
  await app.getByRole("button", { name: "Contribute", exact: true }).click();
  await expect(app.getByRole("dialog", { name: "Confirm transaction" }).getByRole("alert")).toHaveCount(0);
});

test("a transaction is refused when the wallet is not on Onyx", async ({ page, context }) => {
  const app = await openTavernMeetup(page, context);
  await app.evaluate(() => {
    const w = window as unknown as { __wallet: { network: string }; adena: { SwitchNetwork: () => Promise<unknown> } };
    w.adena.SwitchNetwork = async () => ({ status: "success" }); // switching appears to work but does not
    w.__wallet.network = "gnoland1";
  });
  await app.getByLabel(/Amount/).fill("1");
  await app.getByRole("button", { name: "Contribute", exact: true }).click();
  await app.getByRole("button", { name: "Continue to wallet" }).click();
  await expect(app.getByText(/Adena is on gnoland1|Refusing to send/)).toBeVisible();
  const calls = await app.evaluate(() => (window as unknown as { __wallet: { calls: unknown[] } }).__wallet.calls.length);
  expect(calls).toBe(0);
});
