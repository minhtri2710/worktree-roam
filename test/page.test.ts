// The whole way in the real page, on a desktop and a phone: the project's menu, the form, the session in its worktree, its
// branch in the title bar, and the removal that names first what it deletes.
import assert from "node:assert/strict";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { DESKTOP, openPage, owner, PHONE, SHOTS, targetPath } from "@earendil-works/pi-roam/v1/testing";
import { git, makeProject, makeRepository } from "./setup.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SHEET = "[data-worktree-remove]";
const REFUSED = "[data-worktree-refused]";

for (const [name, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const)
	it(`makes a session in a worktree and removes the worktree after a confirmation (${name})`, async () => {
		const { dir, repo } = makeRepository();
		const page = await openPage({ plugins: [ROOT], as: owner, viewport }, context);
		const { browser, server } = page;
		const shot = (what: string) => browser.screenshot(join(SHOTS, `${name}-${what}.png`));
		/** Clicks the button or menu item with `text` inside `within`. */
		const press = async (within: string, text: string, picture?: string) => {
			const found = `[...document.querySelectorAll(${JSON.stringify(`${within} button, ${within} [role=menuitem]`)})].find((e) => e.textContent.trim() === ${JSON.stringify(text)})`;
			await browser.wait(`(() => { const e = ${found}; e?.setAttribute("data-test-press", ""); return e; })()`);
			await browser.settled("[data-test-press]");
			if (picture !== undefined) await shot(picture);
			await browser.click("[data-test-press]");
			await browser.evaluate(
				'document.querySelectorAll("[data-test-press]").forEach((e) => e.removeAttribute("data-test-press"))',
			);
		};
		const fits = async () =>
			assert.ok(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"), "no sideways scroll");
		try {
			const project = await makeProject(server, page.as, repo);
			const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
			await page.open(targetPath([pi, project], { kind: "workspace", workspace: project }));
			if (viewport.phone) await browser.click("[data-coding-rail-open]");
			const row = `[data-coding-row="${project}"]`;
			await browser.settled(row);
			// The phone's drawer slides in.
			await browser.wait("document.getAnimations().every(({ playState }) => playState !== 'running')");
			const { x, y, width, height } = await browser.box(row);
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + width / 2, y: y + height / 2 });
			await browser.click("[data-coding-more]");
			await press("body", "New session in a worktree", "1-menu");

			await browser.type('[data-worktree-new] input[name="branch"]', "main");
			await press("[data-worktree-new]", "Create session");
			await browser.wait('document.querySelector("[data-worktree-new] [data-error-line]")');
			assert.match(await browser.text("[data-worktree-new] [data-error-line]"), /The branch main exists already/);
			await browser.evaluate("document.querySelector('[data-worktree-new] input[name=\"branch\"]').select()");
			await browser.call("Input.insertText", { text: "fix/login" });
			await browser.wait('document.querySelector("[data-worktree-new] [data-error-line]") === null');
			await fits();
			await shot("2-form");
			await press("[data-worktree-new]", "Create session");

			await browser.wait('document.querySelector("[data-worktree]")?.textContent === "fix/login"');
			await fits();
			await shot("3-session");
			const tree = join(`${repo}.worktrees`, "fix-login");
			writeFileSync(join(tree, "notes.txt"), "n\n");
			writeFileSync(join(tree, ".env"), "KEY=1\n");
			git(tree, "commit", "--allow-empty", "-m", "try the login");

			await browser.click("[data-worktree]");
			await browser.settled(SHEET);
			const text = await browser.text(SHEET);
			for (const part of [
				"notes.txt",
				".env",
				"try the login",
				"The branch fix/login and its commits stay.",
				"can't be brought back: they don't go to the Trash",
				"Stop programs that run in the folder first",
			])
				assert.ok(text.includes(part), `the sheet names ${part}: ${text}`);
			assert.ok(
				await browser.evaluate(
					`[...document.querySelectorAll("${SHEET}, ${SHEET} *")].every((e) => e.scrollWidth <= e.clientWidth || e.clientWidth === 0)`,
				),
				"the whole path of the folder shows",
			);
			await shot("4-remove");
			await press(SHEET, "Cancel");
			await browser.wait(`document.querySelector("${SHEET}") === null`);
			assert.ok(existsSync(join(tree, ".env")), "nothing is removed without the confirmation");

			git(tree, "bisect", "start");
			await browser.click("[data-worktree]");
			await browser.settled(REFUSED);
			assert.match(await browser.text(REFUSED), /in the middle of a rebase/);
			await fits();
			await shot("5-refused");
			git(tree, "bisect", "reset");
			await press(REFUSED, "Look again");
			await browser.settled(SHEET);
			writeFileSync(join(tree, "late.txt"), "l\n");
			await press(SHEET, "Remove worktree");
			await browser.wait(`document.querySelector("${SHEET}")?.textContent.includes("Something changed there")`);
			assert.ok(existsSync(tree));
			await shot("6-changed");
			await press(SHEET, "Cancel");
			await browser.wait(`document.querySelector("${SHEET}") === null`);

			await browser.click("[data-worktree]");
			await browser.settled(SHEET);
			assert.match(await browser.text(SHEET), /late\.txt/);
			await press(SHEET, "Remove worktree");
			await browser.wait('document.querySelector("[data-worktree]") === null');
			await shot("7-removed");
			assert.equal(existsSync(tree), false);
			assert.match(git(repo, "log", "-1", "--format=%s", "fix/login"), /try the login/);
		} finally {
			await page.close(context);
			rmSync(dir, { recursive: true, force: true });
		}
	});
