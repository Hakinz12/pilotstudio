import type { Page } from "@playwright/test";
import { expect, test, waitForStudio, type Fakes } from "./fixtures";

const calls = (page: Page) => page.evaluate(() => (window as unknown as { __wallet: { calls: { messages: { value: { func: string; args: string[]; send: string } }[] }[] } }).__wallet.calls.map((c) => c.messages[0]!.value));

/** Gives the fake gallery a real, valid app to hand out: the one open in the studio, renamed. */
async function stockGallery(page: Page, fakes: Fakes, name: string) {
  const saved = await page.evaluate(() => localStorage.getItem("pilotstudio.blueprint.v1"));
  const parsed = JSON.parse(saved ?? "{}") as { name: string };
  fakes.gallery.blueprint = JSON.stringify({ ...parsed, name });
}

const openGallery = async (page: Page) => {
  await page.getByRole("button", { name: "Gallery" }).click();
  return page.getByRole("dialog", { name: "App gallery" });
};

test("browse the gallery and open an app as your own copy", async ({ page, fakes }) => {
  await page.goto("/");
  await waitForStudio(page);
  await stockGallery(page, fakes, "Tavern tips");
  const gallery = await openGallery(page);
  const card = gallery.getByRole("article", { name: "Gallery app Tavern tips" });
  await expect(card).toContainText("3"); // likes
  await expect(card).toContainText("fork of #1");
  await expect(gallery.getByRole("article", { name: "Gallery app Crowdfund" })).toBeVisible();
  await card.getByRole("button", { name: "Open as my copy" }).click();
  await expect(gallery).toHaveCount(0);
  await expect(page.getByTitle("Projects")).toContainText("Tavern tips");
  await expect(page.getByText(/Opened "Tavern tips" as your own copy/)).toBeVisible();
});

test("an unreadable app is refused with a reason instead of opening", async ({ page, fakes }) => {
  fakes.gallery.blueprint = "{}"; // not a valid app
  await page.goto("/");
  await waitForStudio(page);
  const gallery = await openGallery(page);
  await gallery.getByRole("article", { name: "Gallery app Tavern tips" }).getByRole("button", { name: "Open as my copy" }).click();
  await expect(gallery.getByText(/not a valid PilotStudio app/)).toBeVisible();
});

test("publish the open app: confirmation shows the deposit, the wallet gets a Publish call", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  const gallery = await openGallery(page);
  await gallery.getByRole("button", { name: "Publish this app" }).click();
  await expect(gallery.getByLabel("App name")).toHaveValue("Crowdfund");
  await expect(gallery.getByText(/storage deposit of about/)).toBeVisible();
  await gallery.getByLabel("Tagline").fill("Raise GNOT together");
  await gallery.getByRole("button", { name: "Connect Adena to publish" }).click();
  await gallery.getByRole("button", { name: "Publish", exact: true }).click();

  const confirm = page.getByRole("dialog", { name: "Confirm transaction" });
  await expect(confirm.getByText("Publish", { exact: true })).toBeVisible();
  await expect(confirm.getByText(/locks a storage deposit/)).toBeVisible();
  await expect(confirm.getByText(/characters in all/)).toBeVisible(); // the long app is shortened on screen
  await confirm.getByRole("button", { name: "Continue to wallet" }).click();

  await expect(gallery.getByText('Published "Crowdfund".')).toBeVisible();
  const sent = await calls(page);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ func: "Publish", send: "" });
  expect(sent[0]!.args.slice(0, 2)).toEqual(["Crowdfund", "Raise GNOT together"]);
  expect(JSON.parse(sent[0]!.args[3]!)).toMatchObject({ name: "Crowdfund" });
  // After publishing, the person lands on their own apps.
  await expect(gallery.getByRole("button", { name: "My published apps" })).toHaveAttribute("aria-pressed", "true");
});

test("an app opened from the gallery is published back as a fork of it", async ({ page, fakes }) => {
  await page.goto("/");
  await waitForStudio(page);
  await stockGallery(page, fakes, "Tavern tips");
  const gallery = await openGallery(page);
  await gallery.getByRole("article", { name: "Gallery app Tavern tips" }).getByRole("button", { name: "Open as my copy" }).click();

  await (await openGallery(page)).getByRole("button", { name: "Publish this app" }).click();
  const publish = page.getByRole("dialog", { name: "App gallery" });
  await expect(publish.getByText(/Publish as a fork of/)).toContainText("Tavern tips");
  await publish.getByRole("button", { name: "Connect Adena to publish" }).click();
  await publish.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Continue to wallet" }).click();
  await expect(publish.getByText(/Published/)).toBeVisible();
  const sent = await calls(page);
  expect(sent[0]).toMatchObject({ func: "Fork" });
  expect(sent[0]!.args[0]).toBe("2"); // the parent's id
});

test("my published apps can be updated and removed", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  const gallery = await openGallery(page);
  await gallery.getByRole("button", { name: "My published apps" }).click();
  await gallery.getByRole("button", { name: "Connect Adena" }).click();
  const mine = gallery.getByRole("article", { name: "Gallery app Crowdfund" });
  await expect(mine).toBeVisible();
  await expect(gallery.getByRole("article", { name: "Gallery app Tavern tips" })).toHaveCount(0); // someone else's

  await mine.getByRole("button", { name: "Unpublish" }).click();
  await page.getByRole("button", { name: "Continue to wallet" }).click();
  await expect(gallery.getByText('Removed "Crowdfund" from the gallery.')).toBeVisible();
  expect((await calls(page))[0]).toMatchObject({ func: "Unpublish", args: ["1"] });
});

test("a link from the realm's page opens the gallery on that app", async ({ page }) => {
  await page.goto("/?app=2");
  await waitForStudio(page);
  const gallery = page.getByRole("dialog", { name: "App gallery" });
  await expect(gallery.getByRole("article", { name: "Gallery app Tavern tips" })).toHaveCount(1);
  await expect(page).toHaveURL(/\/$/); // the link is tidied once used
});

test("liking an app sends a Like call", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  const gallery = await openGallery(page);
  await gallery.getByRole("article", { name: "Gallery app Tavern tips" }).getByRole("button", { name: "♥ Like" }).click(); // connects first
  await expect(gallery.getByText(/Connect your Adena wallet/)).toBeVisible();
  await expect.poll(async () => page.getByText("g1ftlys…qmyw").count()).toBeGreaterThan(0);
  await gallery.getByRole("article", { name: "Gallery app Tavern tips" }).getByRole("button", { name: "♥ Like" }).click();
  await page.getByRole("button", { name: "Continue to wallet" }).click();
  await expect(gallery.getByText('Liked "Tavern tips".')).toBeVisible();
  expect((await calls(page))[0]).toMatchObject({ func: "Like", args: ["2"] });
});

test("when the node cannot find the gallery realm, the Gallery stays visible, marked as not responding", async ({ page, fakes }) => {
  fakes.gallery.missing = true;
  await page.goto("/");
  await waitForStudio(page);
  const button = page.getByRole("button", { name: /^Gallery/ });
  await expect(button).toContainText("not responding");
  await expect(button).toHaveAttribute("title", /cannot be found on this network/);
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  await page.keyboard.type("gallery");
  await expect(page.getByText("Browse the app gallery… (not responding)")).toBeVisible();
  await page.keyboard.press("Escape");
  // Clicking it explains instead of failing silently, and it recovers when the node does.
  await button.click();
  const gallery = page.getByRole("dialog", { name: "App gallery" });
  await expect(gallery.getByRole("alert")).toContainText("cannot be found on this network right now");
});

test("a healthy gallery is not marked", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  await expect(page.getByRole("button", { name: "Gallery" })).toBeVisible();
  await expect(page.getByText("not responding")).toHaveCount(0);
});

test("a link to a gallery app still opens it and explains when the realm cannot be found", async ({ page, fakes }) => {
  fakes.gallery.missing = true;
  await page.goto("/?app=2");
  await waitForStudio(page);
  const gallery = page.getByRole("dialog", { name: "App gallery" });
  await expect(gallery.getByRole("alert")).toContainText("cannot be found on this network right now");
  await expect(gallery.getByRole("alert")).not.toContainText("InvalidPkgPath");
  // It recovers when the node does: Try again reads the gallery again.
  fakes.gallery.missing = false;
  await gallery.getByRole("button", { name: "Try again" }).click();
  await expect(gallery.getByRole("article", { name: "Gallery app Tavern tips" })).toBeVisible();
});

test("a published app has a short link in Share, and the same app opens from that short address", async ({ page, fakes }) => {
  await page.goto("/");
  await waitForStudio(page);
  await stockGallery(page, fakes, "Crowdfund");

  // By default one link is shown: the long one. The two are never on the page together.
  await page.getByRole("button", { name: "Share" }).click();
  const share = page.getByRole("dialog", { name: "Share and embed" });
  await expect(share.getByLabel("App link (the whole app is inside it)")).toHaveValue(/player\.html#bp=/);
  await expect(share.getByLabel("Short link (stored on the Gno chain)")).toHaveCount(0);

  // Switching "Shorten the link" on, with no wallet yet, says what to do instead of showing nothing.
  await share.getByRole("switch", { name: /Shorten the link/ }).check();
  await expect(share.getByLabel("App link (the whole app is inside it)")).toHaveCount(0);
  await expect(share.getByLabel("Embed in a web page")).toHaveCount(0);
  await share.getByRole("button", { name: "Connect Adena" }).click();

  // The app this person published under the same name is found, and only the short link and embed are shown.
  const short = share.getByLabel("Short link (stored on the Gno chain)");
  await expect(short).toHaveValue(/\/a\/crowdfund-1$/);
  await expect(share.getByLabel("Embed with the short link")).toHaveValue(/src="[^"]+\/a\/crowdfund-1\?embed=1"/);
  await expect(share.getByLabel("App link (the whole app is inside it)")).toHaveCount(0);
  await expect(share.getByRole("link", { name: "Open app" })).toHaveAttribute("href", /\/a\/crowdfund-1$/);

  // Switching it off brings the long link back, and hides the short one.
  await share.getByRole("switch", { name: /Shorten the link/ }).uncheck();
  await expect(share.getByLabel("App link (the whole app is inside it)")).toHaveValue(/player\.html#bp=/);
  await expect(share.getByLabel("Short link (stored on the Gno chain)")).toHaveCount(0);

  // The short address reads the app from the chain (the dev server has no /a/ rewrite, so the query form is used).
  const player = await page.context().newPage();
  await player.goto("/player.html?app=1");
  await expect(player.getByRole("heading", { name: "Crowdfund" }).first()).toBeVisible();
});

test("a short link to an app that is not in the gallery says so", async ({ page }) => {
  await page.goto("/player.html?app=404");
  await expect(page.getByRole("alert")).toContainText("That app is not in the gallery");
});

test("an app published under another name is still found: pick it once and the short link is remembered", async ({ page, fakes }) => {
  fakes.gallery.apps = [
    ...fakes.gallery.apps.filter((a) => a["id"] !== 1),
    { ...(fakes.gallery.apps.find((a) => a["id"] === 1) as Record<string, unknown>), name: "Fund ideas that matter" },
  ];
  await page.goto("/");
  await waitForStudio(page);
  await page.getByRole("button", { name: "Share" }).click();
  const share = page.getByRole("dialog", { name: "Share and embed" });
  await share.getByRole("switch", { name: /Shorten the link/ }).check();
  await share.getByRole("button", { name: "Connect Adena" }).click();

  // The names differ, so nothing is guessed: the person says which published app this is.
  await expect(share.getByLabel("Short link (stored on the Gno chain)")).toHaveCount(0);
  await share.getByLabel("Published app for the short link").selectOption({ label: "Fund ideas that matter (#1)" });
  await expect(share.getByLabel("Short link (stored on the Gno chain)")).toHaveValue(/\/a\/fund-ideas-that-matter-1$/);
  await expect(share.getByLabel("Embed with the short link")).toHaveValue(/\/a\/fund-ideas-that-matter-1\?embed=1/);

  // It is remembered: after a reload, before any wallet is connected, the short link is there.
  await page.reload();
  await waitForStudio(page);
  await page.getByRole("button", { name: "Share" }).click();
  await page.getByRole("switch", { name: /Shorten the link/ }).check();
  await expect(page.getByRole("dialog", { name: "Share and embed" }).getByLabel("Short link (stored on the Gno chain)")).toHaveValue(/\/a\/fund-ideas-that-matter-1$/);
});

test("publishing under a new name remembers it for Share", async ({ page, fakes }) => {
  await page.goto("/");
  await waitForStudio(page);
  const gallery = await openGallery(page);
  await gallery.getByRole("button", { name: "Publish this app" }).click();
  await gallery.getByLabel("App name").fill("Fundlight");
  await gallery.getByRole("button", { name: "Connect Adena to publish" }).click();
  // The chain, once the transaction lands, holds the app under the new name.
  fakes.gallery.apps = [...fakes.gallery.apps, { ...(fakes.gallery.apps.find((a) => a["id"] === 1) as Record<string, unknown>), id: 3, name: "Fundlight" }];
  await gallery.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("dialog", { name: "Confirm transaction" }).getByRole("button", { name: "Continue to wallet" }).click();
  await expect(gallery.getByText('Published "Fundlight".')).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Share" }).click();
  await page.getByRole("switch", { name: /Shorten the link/ }).check();
  await expect(page.getByRole("dialog", { name: "Share and embed" }).getByLabel("Short link (stored on the Gno chain)")).toHaveValue(/\/a\/fundlight-3$/);
});
