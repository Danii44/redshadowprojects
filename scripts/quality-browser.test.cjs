/* eslint-disable @typescript-eslint/no-require-imports -- local test */
const { chromium, expect } = require("@playwright/test"),
  path = require("path"),
  os = require("os");
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    for (const width of [1366, 390, 320, 768]) {
      const p = await b.newPage({
        viewport: { width, height: 900 },
        hasTouch: width < 500,
        colorScheme: width === 768 ? "dark" : "light",
      });
      p.setDefaultTimeout(3500);
      const base = "http://127.0.0.1:3188";
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.route("**/*", (r) =>
        new URL(r.request().url()).origin === base &&
        r.request().method() === "GET"
          ? r.continue()
          : r.abort(),
      );
      const btn = (name) => p.getByRole("button", { name });
      const click = async (name) => btn(name).click();
      const role = async (n) =>
        p.getByLabel("Preview role").selectOption(String(n));
      const shot = async (label) => {
        await p.screenshot({
          path: path.join(
            os.tmpdir(),
            "rs-portal-qa-18",
            "quality" + label + width + ".png",
          ),
        });
        expect(
          await p.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          ),
        ).toBe(0);
      };
      await p.goto(base + "/preview/quality");
      await expect(p.locator(".qa-row")).toHaveCount(3);
      await p.getByLabel("Department").selectOption("2");
      await expect(p.locator(".qa-row")).toHaveCount(1);
      await p.getByLabel("Department").selectOption("all");
      await shot("queue");
      await click(/Drive housing/);
      await expect(p.getByLabel("Studio folder")).toHaveCount(0);
      await expect(btn(/Send brief/)).toBeEnabled();
      await click(/Send brief/);
      await p.getByLabel(/Work completed/).fill("Checked mounting tolerance");
      await click(/Add entry/);
      await click(/^Pass$/);
      const sign = btn(/Sign checklist/);
      await expect(sign).toBeDisabled();
      for (let i = 0; i < 6; i++)
        await p
          .locator(".qa-check")
          .nth(i)
          .getByRole("button", { name: i === 4 ? "N/A" : "Yes" })
          .click();
      await expect(sign).toBeDisabled();
      await p.locator(".qa-check input").nth(4).fill("No prototype required");
      await sign.click();
      await click(/Confirm lead/);
      await expect(p.locator("article")).toContainText("1 unfinished task");
      await click(/Release for delivery/);
      await expect(p.locator("article")).toContainText("Cleared for delivery");
      await role(3);
      await p.getByLabel("Show").selectOption("released");
      await click(/Drive housing/);
      await expect(btn(/Release for delivery/)).toHaveCount(0);
      await expect(p.locator("article")).toContainText("Release approved");
      await p.evaluate(() => scrollTo(0, 0));
      await shot("admin");
      await click(/^Performance$/);
      await expect(p.locator(".qa-person")).toHaveCount(4);
      await p.locator(".qa-person summary").first().click();
      await shot("performance");
      await p.getByLabel("Department").selectOption("2");
      await expect(p.locator(".qa-person")).toHaveCount(2);
      await role(0);
      await p.getByLabel("Show").selectOption("released");
      await click(/Drive housing/);
      await p.getByText("Return for changes", { exact: true }).click();
      await p.getByLabel("Reason").fill("Recheck after changes");
      await click(/Reopen checklist/);
      await expect(sign).toBeDisabled();
      await role(2);
      await click(/^Performance$/);
      await expect(p.locator(".qa-person")).toHaveCount(1);
      await role(1);
      await expect(p.locator(".qa-row")).toHaveCount(1);
      expect(errors).toEqual([]);
      console.log("PASS", width);
      await p.close();
    }
  } finally {
    await b.close();
  }
})();
