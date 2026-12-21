/* eslint-disable @typescript-eslint/no-require-imports -- standalone local test runner */
const { chromium, expect } = require("@playwright/test");
const path = require("node:path");
const fs = require("node:fs");
const out = path.join(require("node:os").tmpdir(), "rs-portal-qa-18");
fs.mkdirSync(out, { recursive: true });
const url = process.env.QA_URL || "http://127.0.0.1:3188/preview/workflow";
if (!/^http:\/\/127\.0\.0\.1:\d+\/preview\/workflow$/.test(url))
  throw Error("Only local fixture URLs allowed");
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const errors = [];
  try {
    for (const width of [1366, 768, 390, 320]) {
      const page = await browser.newPage({
        viewport: { width, height: width > 800 ? 820 : 844 },
      });
      await page.route("**/*", (route) =>
        new URL(route.request().url()).origin === new URL(url).origin
          ? route.continue()
          : route.abort(),
      );
      page.setDefaultTimeout(3500);
      page.on("pageerror", (e) => errors.push(e.message));
      const button = (name) => page.getByRole("button", { name });
      const click = async (name) => button(name).click();
      const role = async (index) =>
        page.getByLabel("Preview role").selectOption(String(index));
      const shot = async (name) => {
        await page.evaluate(async () => {
          await Promise.all(
            document
              .getAnimations()
              .filter((a) => a.effect?.getTiming().iterations === 1)
              .map((a) => a.finished.catch(() => {})),
          );
        });
        await page.screenshot({ path: path.join(out, name + width + ".png") });
        const extra = await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        if (extra > 0) errors.push(name + width + " overflow " + extra);
      };
      try {
        await page.goto(url, { waitUntil: "networkidle" });
        await shot("lead");
        await click(/^Messages,/);
        await click(/Zain Khan/);
        await page
          .getByLabel("Message", { exact: true })
          .fill("Please confirm clearance.");
        await click(/^Send message$/);
        await expect(page.getByRole("log")).toContainText(
          "Please confirm clearance.",
        );
        await shot("chat");
        await click(/^Minimize messages/);
        await click(/^Messages,/);
        await expect(page.getByRole("log")).toContainText(
          "Please confirm clearance.",
        );
        await click(/^Close messages/);
        await role(2);
        await click(/^Messages,/);
        await expect(page.getByRole("dialog")).not.toContainText(
          "Please confirm clearance.",
        );
        await click(/^Close messages/);
        await role(1);
        await shot("member");

        const article = (text) =>
          page.getByRole("article").filter({ hasText: text });
        const rowClick = async (text, name) =>
          article(text).getByRole("button", { name }).click();
        const grille = "Check the speaker grille clearance";
        const speaker = "Portable speaker housing";
        const verify = "Verify final assembly drawings";
        await expect(button(/^Notifications · 1/)).toBeVisible();
        await expect(button(/^Messages, 1 unread/)).toBeVisible();
        await click(/^Notifications ·/);
        await click(/^Messages$/);
        await click(/^Open conversation/);
        await expect(page.getByRole("log")).toContainText(
          "Please confirm clearance.",
        );
        await page
          .getByLabel("Message", { exact: true })
          .fill("Done, I have updated the file.");
        await page.getByLabel("Message", { exact: true }).press("Enter");
        await click(/^Close messages/);
        await expect(button(/^Notifications · 0/)).toBeVisible();
        await role(0);
        await click(/^Messages, 1 unread/);
        await click(/Zain Khan/);
        await expect(page.getByRole("log")).toContainText("Seen");
        await expect(page.getByRole("log")).toContainText(
          "Done, I have updated",
        );
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(
          article(verify).getByRole("button", { name: /Approve/ }),
        ).toHaveCount(0);
        await rowClick(grille, /Request changes/);
        await expect(button(/^Send feedback/)).toBeDisabled();
        await page
          .getByLabel("Requested changes")
          .fill("Keep 2 mm clearance and recheck.");
        await click(/^Send feedback/);
        await expect(article(grille)).toContainText("2 mm");
        await role(1);
        await click(/^Notifications ·/);
        await click(/^Tasks$/);
        await shot("alerts");
        await click(/^Open task/);
        await expect(page.getByRole("article")).toHaveCount(1);
        await expect(article(grille)).toContainText("2 mm");
        await expect(button(/Approve task/)).toHaveCount(0);
        await page
          .getByLabel("Resubmission note")
          .fill("Clearance is now 2 mm.");
        await click(/^Resubmit task/);
        await expect(article(grille)).toContainText("Clearance is now");
        await role(0);
        await click(/^Notifications ·/);
        await click(/^Tasks$/);
        await click(/^Open task/);
        await expect(article(grille)).toContainText("Clearance is now");
        await rowClick(grille, /Approve task/);
        await expect(article(grille)).toHaveCount(0);
        await click(/^Projects$/);
        await expect(page.getByRole("article")).toContainText("completed");
        await shot("projects");
        await click(/^Task reviews/);
        await expect(article(verify)).toBeVisible();
        await expect(article(grille)).toHaveCount(0);
        await click(/^Full projects/);
        await expect(article(speaker)).toBeVisible();
        await expect(article(verify)).toHaveCount(0);
        await role(2);
        await rowClick(verify, /Approve task/);
        await click(/^Full projects/);
        await rowClick(speaker, /Request changes/);
        await page
          .getByLabel("Requested changes")
          .fill("Revise all mounting points");
        await click(/^Send feedback/);
        await role(1);
        await click(/^Full projects/);
        await expect(article(speaker)).toContainText(
          "Revise all mounting points",
        );
        await expect(button(/^Resubmit project/)).toHaveCount(0);
        await expect(button(/^Approve revision/)).toHaveCount(0);
        await role(0);
        await click(/^Notifications ·/);
        await page
          .getByRole("main")
          .getByRole("button", { name: "Projects", exact: true })
          .last()
          .click();
        await click(/^Open project/);
        await expect(article(speaker)).toContainText(
          "Revise all mounting points",
        );
        await page
          .getByLabel("Resubmission note")
          .fill("Mounting points aligned");
        await click(/^Resubmit project/);
        await expect(button(/^Approve revision/)).toHaveCount(0);
        await role(2);
        await click(/^Notifications ·/);
        await click(/^Mark All Read/);
        await expect(button(/^Notifications · 0/)).toBeVisible();
        await page
          .getByRole("main")
          .getByRole("button", { name: "Projects", exact: true })
          .last()
          .click();
        await click(/^Open project/);
        await expect(article(speaker)).toContainText("Mounting points aligned");
        await click(/^Approve revision/);
        await click(/^Projects$/);
        await page.getByText(/Revision history/).click();
        await expect(article(speaker)).toContainText("R1 · approved");
        await expect(article(speaker)).toContainText("in progress");
        await expect(article(speaker)).toContainText("1 needs changes");
        await shot("approved");
        await click(/^Assistant$/);
        await page
          .getByLabel("Ask assistant")
          .fill("task banao check dimensions kal");
        await click(/^Confirm personal task/);
        await expect(page.getByRole("main")).toContainText(/check dimensions/i);

        console.log("PASS", width);
      } catch (err) {
        await shot("failure");
        console.log(String(err).slice(0, 600));
        throw err;
      }
      await page.close();
    }
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 500));
  process.exitCode = 1;
});
