import { expect, test, waitForStudio } from "./fixtures";

const draft = {
  name: "notes",
  summary: "A notice board. Anyone can post; only the owner can delete.",
  code: 'package notes\n\nfunc Render(_ string) string { return "# Notes" }\n',
  test: "package notes\n",
};

test("describe a realm, review the draft and checks, get the deploy command", async ({ page }) => {
  let body: { message: string; previous?: unknown } = { message: "" };
  await page.route("**/api/realm", async (route) => {
    body = JSON.parse(route.request().postData() ?? "{}");
    await route.fulfill({ json: { ok: true, text: "Here is a notice board.", history: [], draft, findings: [{ severity: "warning", message: "No function checks who the caller is." }] } });
  });
  await page.goto("/");
  await waitForStudio(page);
  await page.getByRole("button", { name: "Realm", exact: true }).click();
  await page.getByLabel("Describe the realm").fill("A notice board");
  await page.getByRole("button", { name: "Write the realm" }).click();

  await expect(page.getByText("A notice board. Anyone can post")).toBeVisible();
  await expect(page.getByText("Review: No function checks who the caller is.")).toBeVisible();
  await expect(page.getByLabel("Realm code")).toContainText("package notes");
  await page.getByRole("button", { name: "notes_test.gno" }).click();
  await expect(page.getByLabel("Test code")).toBeVisible();

  await expect(page.getByText("<your g1 address>")).toBeVisible();
  await page.getByPlaceholder("g1…").fill("g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw");
  await page.getByPlaceholder("mykey").fill("main");
  await expect(page.getByText("bash ~/Downloads/realm-notes.sh g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw main")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download realm-notes.sh" }).click();
  expect((await download).suggestedFilename()).toBe("realm-notes.sh");

  // A follow-up sends the current draft so the AI changes it instead of starting over.
  await page.getByLabel("Describe the realm").fill("only the owner can post");
  await page.getByRole("button", { name: "Update the realm" }).click();
  await expect.poll(() => (body.previous as { name?: string } | undefined)?.name).toBe("notes");

  // The draft survives a reload.
  await page.reload();
  await waitForStudio(page);
  await page.getByRole("button", { name: "Realm", exact: true }).click();
  await expect(page.getByText("A notice board. Anyone can post")).toBeVisible();
});

test("a draft with errors cannot be downloaded", async ({ page }) => {
  await page.route("**/api/realm", (route) => route.fulfill({ json: { ok: true, text: "Draft.", history: [], draft, findings: [{ severity: "error", message: "The code needs a package line." }] } }));
  await page.goto("/");
  await waitForStudio(page);
  await page.getByRole("button", { name: "Realm", exact: true }).click();
  await page.getByLabel("Describe the realm").fill("x");
  await page.getByRole("button", { name: "Write the realm" }).click();
  await expect(page.getByRole("button", { name: "Download realm-notes.sh" })).toBeDisabled();
});

test("the app's front page can be generated as a realm without any AI, and deployed with the usual script", async ({ page }) => {
  let aiCalled = false;
  await page.route("**/api/realm", (route) => { aiCalled = true; return route.abort(); });
  await page.goto("/");
  await waitForStudio(page);
  await page.getByRole("button", { name: "Realm", exact: true }).click();
  await page.getByRole("button", { name: /without live data/ }).click();

  await expect(page.getByLabel("Realm code")).toContainText("func Render(path string) string");
  await expect(page.getByLabel("Realm code")).toContainText("package crowdfund_ui");
  await expect(page.getByText("The front page of Crowdfund").first()).toBeVisible();
  await expect(page.getByText("Live data is not copied into the page")).toBeVisible();
  await page.getByRole("button", { name: /_test.gno/ }).click();
  await expect(page.getByLabel("Test code")).toContainText("TestEveryPageRenders");
  await page.getByPlaceholder("g1…").fill("g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw");
  await page.getByPlaceholder("mykey").fill("main");
  await expect(page.getByText("bash ~/Downloads/realm-crowdfund_ui.sh g1ftlysm769gg8zzda6egdq3jr8n9jmkkdgwqmyw main")).toBeVisible();
  expect(aiCalled).toBe(false);
});

test("the front page can read live data from the app's realm, and the deploy script is built to check it on the chain", async ({ page }) => {
  await page.goto("/");
  await waitForStudio(page);
  await page.getByRole("button", { name: "Realm", exact: true }).click();
  await page.getByRole("button", { name: "Generate with live data" }).click();
  await expect(page.getByLabel("Realm code")).toContainText("func embed(read func() string");
  await expect(page.getByLabel("Realm code")).toContainText('data1 "gno.land/r/');
  await expect(page.getByText("simulated deploy instead").first()).toBeVisible();
  await expect(page.getByText("It reads live data from your app's realm each time the page is opened.")).toBeVisible();
});
