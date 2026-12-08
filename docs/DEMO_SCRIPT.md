# PilotStudio demo video: script and shot list

**Length:** 3:00 or a little under. **Format:** screen recording with your voice, 1080p, no music needed.
**Why this order:** the judging weights are technical 40%, user appeal 20%, creativity 20%, docs and demo 20%. The first 45 seconds must make a judge understand the idea and see it working. The on-chain moment goes in the middle, where it can't be missed. The close states the proof (tests, CI) and the limits, because honest limits build trust.

## Before you record

- Use the live site: https://pilotstudio.vercel.app. Dark theme. Browser zoom 110%. Hide bookmarks and other tabs.
- Fund your Adena address from https://faucet.gno.land (pick Onyx) and check Adena shows the Onyx network.
- Create two or three real campaigns beforehand so the list has real data. Do **not** reuse the sample campaigns in the banner image.
- Do one full practice run. Do the Contribute transaction once off-camera and note how long it takes to confirm.
- Reset the studio before you start (menu, "Reset example") so the demo steps start clean.
- Record with OBS, Windows Game Bar (Win+G), or Loom. Record the voice in a quiet room. Re-record single scenes rather than the whole video.

## Script

Times are targets. Read it in your own words; the lines are a guide, not a text to recite.

### 0:00 to 0:20. The problem and the idea
**On screen:** the studio on the crowdfunding example, graph and app side by side.
**Say:** "Building a Gno app means writing a realm and then a frontend for it. PilotStudio removes the second job. You describe the app, shape it on a graph or in code, and it runs live against a real realm on the Onyx testnet."

### 0:20 to 0:45. It's real
**On screen:** the app preview showing real campaigns. Click one to open it.
**Say:** "This is a crowdfunding realm I deployed on Onyx. The list you see is read straight from the chain. Nothing here is a mock-up."
**Show:** the `Live on onyx-1` label and the realm path.

### 0:45 to 1:30. Talk to it
**On screen:** AI chat. Click **▶ Play the guided demo**, then Apply on the first step.
**Say:** "I ask for an About page with a menu link. The AI doesn't just change my app. It proposes a change, and I see it ghosted on the graph first. Green is new, amber changed, red removed. I can accept or reject."
Click **Apply**. Show the About page appear in the app and the graph.
**Say:** "That demo is scripted so it always works. Now the real AI."
Type your own request, for example "Add a page that only shows funded campaigns". Show the ghost, apply it.
**Say:** "If a change would break the app, it's rejected before I ever see it."

### 1:30 to 1:55. One app, three ways to edit
**On screen:** switch to the Code view, change a title in the JSON, switch back to the graph. Press **Ctrl+Z**.
**Say:** "The AI, the graph and the code all edit the same blueprint, so they never disagree. And everything is undoable."

### 1:55 to 2:25. The on-chain moment
**On screen:** click **Open app** to open the finished app. Click **Connect Adena**, open a campaign, enter 1 GNOT, click **Contribute**, check the confirmation (realm, amount, network), click **Continue to wallet**, approve in Adena.
**Say:** "This is the finished app on its own page. I connect my wallet and contribute one GNOT. The app first shows exactly what will be sent, then Adena signs it. That's a real transaction."
Wait for "Contribute succeeded" and show the transaction hash. If you have time, open the transaction on an Onyx explorer.
**Only show this if it really works.** If the transaction fails, say what happened and show the plain-language error. Don't fake it.

### 2:25 to 2:45. Share it, make it yours, bring your own realm
**On screen:** back in the studio. Click an Application node and change the colour, logo and tagline. Click **Share** and show the link and the embed snippet. Press **Ctrl+K**, choose **Import a realm**, paste a realm path.
**Say:** "I can brand the finished app, share it with a link, or embed it in any page. And it works with any public realm: paste a path and PilotStudio builds the pages and forms for it."

### 2:45 to 3:00. Proof and honesty
**On screen:** the GitHub repo and README, then the Actions tab with a green check.
**Say:** "275 unit tests and 15 browser tests run on every push. I built this with an AI coding assistant, and the README says so. It's a testnet tool: the AI edits the app, it doesn't write new realms yet. Try it at pilotstudio.vercel.app."

## Shot list (checklist)

1. Studio, graph and app side by side
2. Live campaign list, opening one campaign
3. Guided demo, first step ghosted, then applied
4. Your own AI request, ghosted, then applied
5. Code view edit, graph updates, undo
6. Open app, connect Adena, Contribute, success message and hash
7. Look editor, Share dialog, import a realm
8. GitHub: README, green Actions check

## If something goes wrong

- **No funds yet:** record everything except scene 6, and say in the video that the transaction step is shown in the README instead. Don't claim it.
- **AI is slow or rate-limited:** lean on the guided demo, which doesn't call the AI. Say it's scripted.
- **Adena won't connect:** check it's unlocked and on Onyx, then reload the page and try again.

## After recording

- Upload to YouTube as unlisted, or to Loom, and put the link in the README and the DoraHacks submission.
- Trim dead time. A tight 2:40 beats a loose 3:00.
- Watch it once on your phone to check the text is readable.
