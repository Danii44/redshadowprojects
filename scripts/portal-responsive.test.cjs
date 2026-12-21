/* eslint-disable @typescript-eslint/no-require-imports -- standalone local QA */
const { chromium, expect } = require("@playwright/test"),
  path = require("node:path"),
  os = require("node:os"),
  fs = require("node:fs");
const base = "http://127.0.0.1:3188",
  dir = path.join(os.tmpdir(), "rs-portal-qa-18");
fs.mkdirSync(dir, { recursive: true });
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  let failures = 0;
  try {
    for (const width of [390, 1366, 320, 768, 1024]) {
      const mobile = width < 768,
        reduce = width === 320;
      const p = await b.newPage({
        viewport: { width, height: 844 },
        hasTouch: mobile,
        isMobile: mobile,
        colorScheme: width === 768 ? "dark" : "light",
        timezoneId: "Asia/Karachi",
        reducedMotion: reduce ? "reduce" : "no-preference",
      });
      p.setDefaultTimeout(3700);
      let step = "start";
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message.slice(0, 90)));
      await p.route("**/*", (r) =>
        new URL(r.request().url()).origin === base &&
        r.request().method() === "GET"
          ? r.continue()
          : r.abort(),
      );
      const button = (name) =>
        p.getByRole("button", { name, exact: typeof name === "string" });
      const press = async (l) => (mobile ? l.tap() : l.click());
      const nav = async (v) => {
        step = "go " + v;
        if (width < 1024) await press(button("Open navigation"));
        await press(
          p.locator("nav").getByRole("button", { name: v, exact: true }),
        );
        await expect(
          p.locator("header.studio-toolbar .studio-toolbar-title"),
        ).toHaveText(v);
      };
      const shot = async (label) => {
        step = label;
        await p.waitForTimeout(380);
        const extra = await p.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        if (extra > 0) errors.push(label + " overflow " + extra);
        await p.screenshot({
          path: path.join(dir, "final" + label + width + ".png"),
        });
      };
      try {
        await p.goto(base + "/login");
        await shot("login");
        await p.goto(base + "/preview");
        await p.locator(".studio-page-heading").waitFor();
        await shot("dash");
        step = "palette";
        if (mobile) await press(button("Search and commands"));
        else await p.keyboard.press("Control+k");
        await expect(p.locator("dialog[open]")).toHaveCount(1);
        await expect(p.locator("dialog input")).toBeFocused();
        await p.locator("dialog input").fill("Mobile Banking");
        await expect(p.locator("dialog")).toContainText("Mobile Banking");
        await p.keyboard.press("Escape");
        await expect(p.locator("dialog[open]")).toHaveCount(0);
        await nav("Projects");
        await shot("projects");
        step = "drawer";
        await press(p.locator(".project-title-button").first());
        await p.locator("dialog[open]").waitFor();
        await shot("drawer");
        await expect(p.getByRole("dialog")).not.toContainText("No deadline");
        expect(
          await p
            .locator("dialog[open]")
            .evaluate((e) => getComputedStyle(e).animationName),
        ).toBe(reduce ? "none" : "drawer-appear");
        await p.keyboard.press("Escape");
        await expect(p.locator("dialog[open]")).toHaveCount(0);
        await nav("Tasks");
        await shot("tasks");
        step = "filters";
        const tab = p.getByRole("group", { name: "Filter tasks by status" });
        await press(tab.getByRole("button", { name: /Changes Requested/ }));
        await expect(p.getByText("No tasks found")).toBeVisible();
        await press(tab.getByRole("button", { name: /In Review/ }));
        await expect(p.locator(".task-list-entry")).toHaveCount(1);
        await nav("Calendar");
        await shot("calendar");
        step = "date entry";
        const date = button(/^Schedule task on/).nth(10);
        const dateLabel = await date.getAttribute("aria-label");
        expect(
          await date.evaluate((e) =>
            Number(e.previousElementSibling.textContent),
          ),
        ).toBe(Number(dateLabel.slice(-2)));
        await date.focus();
        await p.keyboard.press("Enter");
        await expect(p.getByRole("dialog")).toBeVisible();
        await p.keyboard.press("Escape");
        await expect(p.getByRole("dialog")).toHaveCount(0);
        step = "history";
        await p.goBack();
        await expect(
          tab.getByRole("button", { name: /In Review/ }),
        ).toHaveAttribute("aria-pressed", "true");
        await p.goForward();
        await expect(date).toBeVisible();
        await p.goto(base + "/preview/workflow");
        await press(button(/^Messages,/));
        const chat = p.getByRole("dialog", { name: "Messages" });
        await expect(chat).toBeVisible();
        expect(
          await chat.evaluate((el) => getComputedStyle(el).animationName),
        ).toBe(reduce ? "none" : "chat-enter");
        await shot("chat");
        await press(button("Minimize messages"));
        await expect(chat).toHaveCount(0);
        await expect(button(/^Messages,/)).toBeFocused();
        expect(errors).toEqual([]);
        console.log("PASS", width);
      } catch (e) {
        failures++;
        console.log("FAIL", width, step, errors, e.message.slice(0, 330));
        await p.screenshot({ path: path.join(dir, "failUX" + width + ".png") });
      } finally {
        await p.close();
      }
    }
  } finally {
    await b.close();
  }
  if (failures) process.exitCode = 1;
})();
