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
