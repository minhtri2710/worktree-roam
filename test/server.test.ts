// Each rule of the worktrees, on a real server and real git repositories.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sleep,
	type TypedPath,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { type Contents, Worktrees } from "../contract.ts";
import { Checkout } from "../src/git.ts";
import { git, makeProject, makeRepository, makeSession, thisDevice } from "./setup.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let server: TestServer;
let owner: PagePerson;
let machine: MachineId;
let dir: string;
let repo: string;
let project: WorkspaceId;

before(async () => {
	server = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(server, context);
	machine = await thisDevice(server);
});
after(() => server?.close(context));
beforeEach(async () => {
	({ dir, repo } = makeRepository());
	project = await makeProject(server, owner, repo);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function as<T>(who: PiRoamPrincipal, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await server.client(who, context)).root(fn, context);
}
const path = (folder: string) => folder as TypedPath;
const make = (branch: string, from = "main", folder = repo): Promise<{ session: SessionId }> =>
	as(owner, async (ctx) =>
		(await ctx.get(Worktrees, { workspace: project, machine })).make({ folder: path(folder), branch, from }, ctx),
	);
const look = (session: WorkspaceId, folder: string): Promise<Contents> =>
	as(owner, async (ctx) =>
		(await ctx.get(Worktrees, { workspace: session, machine })).look({ folder: path(folder) }, ctx),
	);
const remove = (session: WorkspaceId, folder: string, seen: string): Promise<unknown> =>
	as(owner, async (ctx) =>
		(await ctx.get(Worktrees, { workspace: session, machine })).remove({ folder: path(folder), seen }, ctx),
	);
const branches = () => git(repo, "branch", "--format=%(refname:short)").split("\n");
const worktree = (name: string) => join(`${repo}.worktrees`, name);

it("makes the branch and its worktree beside the repository, and a session that works there", async () => {
	mkdirSync(join(repo, "packages"));
	writeFileSync(join(repo, "packages", "b.txt"), "b\n");
	git(repo, "add", ".");
	git(repo, "commit", "-m", "packages");
	writeFileSync(join(repo, "a.txt"), "changed\n");
	const { session } = await make("fix/login", "main", join(repo, "packages"));
	const tree = worktree("fix-login");
	assert.equal(git(tree, "branch", "--show-current"), "fix/login");
	assert.equal(readFileSync(join(tree, "a.txt"), "utf8"), "one\n");
	assert.equal(git(repo, "status", "--porcelain"), "M a.txt");
	const { others } = await look(project, tree);
	assert.equal(others, 1, "the session works in the worktree");
	assert.equal((await look(session, join(tree, "packages"))).others, 0);
});

it("refuses a branch or folder that is there, and leaves both as they are", async () => {
	git(repo, "branch", "kept");
	await assert.rejects(make("kept"), /branchThere/);
	mkdirSync(worktree("mine"), { recursive: true });
	writeFileSync(join(worktree("mine"), "f"), "f");
	await assert.rejects(make("mine"), /folderThere/);
	assert.ok(existsSync(join(worktree("mine"), "f")));
	assert.deepEqual(branches(), ["kept", "main"]);
	for (const name of ["--force", "HEAD", "@"]) await assert.rejects(make(name), /badBranch/);
	await assert.rejects(make("new", "--all"), /noCommit/);
});

it("takes back the branch and the folder when git fails halfway", async () => {
	writeFileSync(join(repo, ".git", "hooks", "post-checkout"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
	await assert.rejects(make("halfway"), /gitFailed/);
	assert.deepEqual(branches(), ["main"]);
	assert.equal(existsSync(worktree("halfway")), false);
});

it("names what is uncommitted, ignored, unpushed and on no branch", async () => {
	const { session } = await make("full");
	const tree = worktree("full");
	// Settings that would hide files from a plain `git status`.
	git(repo, "config", "status.showUntrackedFiles", "no");
	git(tree, "commit", "--allow-empty", "-m", "on the branch");
	git(tree, "checkout", "--detach");
	git(tree, "commit", "--allow-empty", "-m", "on nothing");
	git(tree, "checkout", "full");
	writeFileSync(join(tree, "a.txt"), "two\n");
	writeFileSync(join(tree, "new.txt"), "new\n");
	writeFileSync(join(tree, ".env"), "KEY=1\n");
	const seen = await look(session, tree);
	assert.equal(seen.branch, "full");
	assert.deepEqual(seen.uncommitted, { count: 2, names: ["a.txt", "new.txt"] });
	assert.deepEqual(seen.ignored, { count: 1, names: [".env"] });
	assert.deepEqual(
		seen.unpushed.names.map((name) => name.replace(/^\w+ /, "")),
		["on the branch"],
	);
	assert.deepEqual(
		seen.loose.names.map((name) => name.replace(/^\w+ /, "")),
		["on nothing"],
	);
});

it("removes a worktree as the person saw it, and never its branch", async () => {
	const { session } = await make("done");
	const tree = worktree("done");
	git(tree, "commit", "--allow-empty", "-m", "work");
	const work = git(tree, "rev-parse", "HEAD");
	writeFileSync(join(tree, "new.txt"), "new\n");
	writeFileSync(join(tree, ".env"), "KEY=1\n");
	await remove(session, tree, (await look(session, tree)).seen);
	assert.equal(existsSync(tree), false);
	assert.equal(git(repo, "rev-parse", "done"), work);
});

it("refuses a removal when a file, a commit or a session came since the person looked", async () => {
	const { session } = await make("moving");
	const tree = worktree("moving");
	let { seen } = await look(session, tree);
	writeFileSync(join(tree, ".env"), "KEY=1\n");
	await assert.rejects(remove(session, tree, seen), /changed/);
	({ seen } = await look(session, tree));
	git(tree, "commit", "--allow-empty", "-m", "later");
	await assert.rejects(remove(session, tree, seen), /changed/);
	({ seen } = await look(session, tree));
	// Through a link: the same folder by another name.
	symlinkSync(tree, join(dir, "link"));
	await makeSession(server, owner, project, machine, join(dir, "link"));
	await assert.rejects(remove(session, tree, seen), /changed/);
	assert.ok(existsSync(join(tree, ".env")));
});

it("removes only worktrees made here: not the repository, not one a person made elsewhere", async () => {
	git(repo, "worktree", "add", "-b", "hand", join(dir, "hand"));
	for (const folder of [repo, join(dir, "hand")]) {
		await assert.rejects(look(project, folder), /notOurs/);
		await assert.rejects(remove(project, folder, ""), /notOurs/);
		assert.ok(existsSync(join(folder, "a.txt")));
	}
});

it("takes back the branch and the folder when the session can't be made", async () => {
	const { session } = await make("first"); // A session holds no sessions.
	await assert.rejects(
		as(owner, async (ctx) =>
			(await ctx.get(Worktrees, { workspace: session, machine })).make(
				{ folder: path(repo), branch: "nobody", from: "main" },
				ctx,
			),
		),
		/leafHoldsNoWorkspaces/,
	);
	assert.deepEqual(branches(), ["first", "main"]);
	assert.equal(existsSync(worktree("nobody")), false);
});

it("takes a branch name as long as the form allows", async () => {
	const long = "b".repeat(200);
	const { session } = await make(long);
	assert.equal((await look(session, worktree(long))).branch, long);
});

/** A second session in `tree`; `go` has its agent work there for a while, `stop` ends that. */
async function agentIn(tree: string) {
	const provider = await testModelProvider(
		server,
		{ workspace: project, by: owner, script: [callAnswer("bash", { command: "sleep 20" }), "Done."] },
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const other = await makeSession(server, owner, project, machine, tree, { model });
	const author = { kind: "plugin", plugin: ids.plugin("beowulf.worktree"), name: "Test" } as const;
	return {
		go: () =>
			server.host.root(async (ctx) => {
				const control = await ctx.get(SessionControl, { session: other });
				await control.send({ text: "Go.", author, requestId: "go", whenBusy: "steer" }, ctx);
			}, context),
		stop: () =>
			server.host.root(async (ctx) => {
				await (await ctx.get(SessionControl, { session: other })).stop({}, ctx);
			}, context),
	};
}

it("refuses a removal while an agent works there", async () => {
	await make("busy");
	const tree = worktree("busy");
	const agent = await agentIn(tree);
	const { seen } = await look(project, tree);
	await agent.go();
	await assert.rejects(remove(project, tree, seen), /working/);
	await agent.stop();
	assert.ok(existsSync(join(tree, "a.txt")));
});

it("finds an agent at work in a folder whose name changed its letter case since", async (t) => {
	await make("ren");
	if (!existsSync(worktree("REN"))) return t.skip("the volume tells letter case apart");
	const agent = await agentIn(worktree("ren"));
	await agent.go();
	renameSync(worktree("ren"), worktree("between"));
	renameSync(worktree("between"), worktree("Ren"));
	const { others, seen } = await look(project, worktree("Ren"));
	assert.equal(others, 2);
	await assert.rejects(remove(project, worktree("Ren"), seen), /working/);
	await agent.stop();
});

it("finds an agent at work in a worktree made anew in other letter case", async (t) => {
	await make("fix/login");
	if (!existsSync(worktree("FIX-LOGIN"))) return t.skip("the volume tells letter case apart");
	const agent = await agentIn(worktree("fix-login"));
	await remove(project, worktree("fix-login"), (await look(project, worktree("fix-login"))).seen);
	await make("Fix-Login");
	const tree = worktree("Fix-Login");
	await agent.go();
	const { others, seen } = await look(project, tree);
	assert.equal(others, 3, "those of the old worktree and the one of the new");
	await assert.rejects(remove(project, tree, seen), /working/);
	assert.ok(existsSync(join(tree, "a.txt")));
	await agent.stop();
});

/** Neither looks at nor removes `tree`, for `why`. */
async function refuses(session: SessionId, tree: string, why: RegExp) {
	await assert.rejects(look(session, tree), why);
	await assert.rejects(remove(session, tree, ""), why);
	assert.ok(existsSync(join(tree, "a.txt")));
}

it("counts an agent whose folder can't be told as there, and one whose folder is gone as not", async () => {
	await make("doubt");
	const tree = worktree("doubt");
	const [locked, gone] = [join(dir, "locked"), join(dir, "gone")];
	mkdirSync(join(locked, "in"), { recursive: true });
	mkdirSync(gone);
	const agent = await agentIn(join(locked, "in"));
	await agentIn(gone);
	await agent.go();
	assert.equal((await look(project, tree)).others, 1);
	rmSync(gone, { recursive: true });
	chmodSync(locked, 0o000);
	try {
		const { others, seen } = await look(project, tree);
		assert.equal(others, 2);
		await assert.rejects(remove(project, tree, seen), /working/);
		assert.ok(existsSync(join(tree, "a.txt")));
	} finally {
		chmodSync(locked, 0o755);
	}
	await agent.stop();
});

it("names files whose edits git was told to hide", async () => {
	const { session } = await make("hidden");
	const tree = worktree("hidden");
	writeFileSync(join(tree, "b.txt"), "one\n");
	writeFileSync(join(tree, "c.txt"), "one\n");
	git(tree, "add", ".");
	git(tree, "commit", "-m", "more");
	const { seen } = await look(session, tree);
	git(tree, "update-index", "--skip-worktree", "a.txt", "c.txt");
	git(tree, "update-index", "--assume-unchanged", "b.txt");
	writeFileSync(join(tree, "a.txt"), "hours of work\n");
	writeFileSync(join(tree, "b.txt"), "hours of work\n");
	rmSync(join(tree, "c.txt")); // As in a sparse checkout: nothing there to lose.
	await assert.rejects(remove(session, tree, seen), /changed/);
	assert.deepEqual((await look(session, tree)).hidden, { count: 2, names: ["a.txt", "b.txt"] });
});

it("refuses a worktree with a submodule, also one that is only in the worktree's git folder", async () => {
	const { session } = await make("sub");
	const tree = worktree("sub");
	git(tree, "-c", "protocol.file.allow=always", "submodule", "add", join(dir, "remote.git"), "lib");
	await refuses(session, tree, /holdsRepository/);
	git(tree, "commit", "-m", "lib");
	const own = ["-c", "user.name=T", "-c", "user.email=t@example.com"];
	git(join(tree, "lib"), ...own, "commit", "--allow-empty", "-m", "only here");
	git(tree, "submodule", "deinit", "-f", "lib");
	git(tree, "checkout", "--detach", "main");
	writeFileSync(join(tree, "new.txt"), "new\n");
	await refuses(session, tree, /holdsRepository/);
	assert.ok(existsSync(git(tree, "rev-parse", "--path-format=absolute", "--git-path", "modules/lib")));
});

it("refuses a worktree with a repository somewhere inside, also in an ignored folder or a bare one", async () => {
	for (const [branch, folder, ...bare] of [
		["nested", "deep/nested"],
		["ignored", "build/nested"],
		["bare", "build/bare", "--bare"],
	] as const) {
		const { session } = await make(branch);
		git(worktree(branch), "init", ...bare, folder);
		if (bare.length > 0) {
			// Old repositories have a link there.
			renameSync(join(worktree(branch), folder, "HEAD"), join(worktree(branch), folder, "head-file"));
			symlinkSync("head-file", join(worktree(branch), folder, "HEAD"));
		}
		await refuses(session, worktree(branch), /holdsRepository/);
	}
});

it("takes a plain file named HEAD for what it is", async () => {
	const { session } = await make("heads");
	const tree = worktree("heads");
	mkdirSync(join(tree, "src"));
	writeFileSync(join(tree, "src", "HEAD"), "tracked\n");
	git(tree, "add", ".");
	git(tree, "commit", "-m", "a file named HEAD");
	mkdirSync(join(tree, "build", "objects"), { recursive: true });
	writeFileSync(join(tree, "build", "HEAD"), "ignored\n");
	await remove(session, tree, (await look(session, tree)).seen);
	assert.equal(existsSync(tree), false);
	assert.match(git(repo, "log", "-1", "--format=%s", "heads"), /a file named HEAD/);
});

it("refuses while a rebase, merge, cherry-pick, revert, am or bisect is under way", async () => {
	const { session } = await make("busy-git");
	const tree = worktree("busy-git");
	const commit = (text: string) => {
		writeFileSync(join(tree, "a.txt"), text);
		git(tree, "commit", "-am", text);
	};
	git(tree, "checkout", "-b", "side");
	commit("theirs");
	git(tree, "format-patch", "-1", "-o", join(dir, "patches"));
	git(tree, "checkout", "busy-git");
	commit("mine");
	commit("mine again");
	const patch = join(dir, "patches", "0001-theirs.patch");
	const stops = async (start: readonly string[], end: readonly string[]) => {
		assert.throws(() => git(tree, ...start), "it stops at a conflict");
		await refuses(session, tree, /underWay/);
		git(tree, ...end);
	};
	await stops(["merge", "side"], ["merge", "--abort"]);
	await stops(["cherry-pick", "side"], ["cherry-pick", "--abort"]);
	await stops(["revert", "HEAD~1"], ["revert", "--abort"]);
	await stops(["am", patch], ["am", "--abort"]);
	git(tree, "bisect", "start");
	await refuses(session, tree, /underWay/);
	git(tree, "bisect", "reset");
	await look(session, tree); // Nothing is under way: it may go.
	writeFileSync(join(tree, ".gitignore"), "hours of work\n");
	await stops(["rebase", "--autostash", "side"], ["rebase", "--abort"]);
	assert.equal(readFileSync(join(tree, ".gitignore"), "utf8"), "hours of work\n");
});

it("refuses while only an autostash, or only the rest of a cherry-pick, is left", async () => {
	const { session } = await make("left");
	const tree = worktree("left");
	const kept = (name: string) => existsSync(join(git(tree, "rev-parse", "--absolute-git-dir"), name));
	git(tree, "checkout", "-b", "picks");
	for (const text of ["one more", "two more"]) {
		writeFileSync(join(tree, "a.txt"), text);
		git(tree, "commit", "-am", text);
	}
	git(tree, "checkout", "left");
	writeFileSync(join(tree, "a.txt"), "mine");
	git(tree, "commit", "-am", "mine");
	writeFileSync(join(tree, ".gitignore"), "hours of work\n");
	assert.throws(() => git(tree, "merge", "--squash", "--autostash", "picks"));
	assert.ok(kept("MERGE_AUTOSTASH") && !kept("MERGE_HEAD"));
	await refuses(session, tree, /underWay/);
	git(tree, "reset", "--hard");
	assert.throws(() => git(tree, "cherry-pick", "left..picks"));
	writeFileSync(join(tree, "a.txt"), "both");
	git(tree, "commit", "-am", "by hand");
	assert.ok(kept("sequencer") && !kept("CHERRY_PICK_HEAD"));
	await refuses(session, tree, /underWay/);
});

it("names a commit that only a ref of the worktree itself has", async () => {
	const { session } = await make("refs");
	const tree = worktree("refs");
	const only = git(tree, "commit-tree", "-m", "only a ref", "HEAD^{tree}");
	git(tree, "update-ref", "refs/worktree/kept", only);
	const { loose } = await look(session, tree);
	assert.deepEqual(
		loose.names.map((name) => name.replace(/^\w+ /, "")),
		["only a ref"],
	);
});

it("uses --force only against git's objection to named files, not to a submodule", async () => {
	await make("forced");
	const tree = worktree("forced");
	git(tree, "-c", "protocol.file.allow=always", "submodule", "add", join(dir, "remote.git"), "lib");
	git(tree, "commit", "-m", "lib");
	git(tree, "submodule", "deinit", "-f", "lib");
	git(tree, "checkout", "--detach", "main");
	const modules = git(tree, "rev-parse", "--path-format=absolute", "--git-path", "modules/lib");
	const env = new NodeExecutionEnv({ cwd: dir });
	// Straight to `remove`: `contents` refuses this worktree before.
	const checkout = (await Checkout.at(env, tree, context))!;
	const named = { uncommitted: { count: 1, names: ["new.txt"] } } as Contents;
	writeFileSync(join(tree, "new.txt"), "new\n");
	await assert.rejects(checkout.remove(named), /gitFailed/);
	assert.ok(existsSync(modules));
});

it("lets git refuse what it objects to beside the named files", async () => {
	const { session } = await make("locked");
	const tree = worktree("locked");
	writeFileSync(join(tree, "new.txt"), "new\n");
	git(tree, "worktree", "lock", tree);
	await assert.rejects(remove(session, tree, (await look(session, tree)).seen), /gitFailed/);
	assert.ok(existsSync(join(tree, "new.txt")));
});

it("serves people with Use on the machine only", async () => {
	const { session } = await make("closed");
	const viewer = await person(server, { name: "Ann", in: [project], role: "viewer" }, context);
	for (const [who, why] of [
		[viewer, /Use on the machine only/],
		[{ kind: "worker", session } as PiRoamPrincipal, /people only/],
	] as const)
		await assert.rejects(
			as(who, async (ctx) =>
				(await ctx.get(Worktrees, { workspace: session, machine })).look({ folder: path(worktree("closed")) }, ctx),
			),
			why,
		);
});

it("refuses who may make no session there before git makes or runs anything", async () => {
	const ran = join(dir, "ran");
	writeFileSync(join(repo, ".git", "hooks", "post-checkout"), `#!/bin/sh\ntouch "${ran}"\n`, { mode: 0o755 });
	const viewer = await person(server, { name: "Bea", in: [project], role: "viewer" }, context);
	const source = { kind: "plugin", plugin: ids.plugin("beowulf.worktree") } as const;
	const party = { kind: "person", person: viewer.person } as const;
	const things = await thingsStore(server.host, context);
	await things.setRole({ workspace: project, party, role: "editor", thing: machine, source, by: source }, context);
	await assert.rejects(
		as(viewer, async (ctx) =>
			(await ctx.get(Worktrees, { workspace: project, machine })).make(
				{ folder: path(repo), branch: "nobody", from: "main" },
				ctx,
			),
		),
		/noMake/,
	);
	assert.equal(existsSync(ran), false);
	assert.deepEqual(branches(), ["main"]);
});

it("refuses who lost the right to make a session while git ran, and takes back what git made", async () => {
	const editor = await person(server, { name: "Lost", in: [project], role: "editor" }, context);
	const things = await thingsStore(server.host, context);
	const source = { kind: "plugin", plugin: ids.plugin("beowulf.worktree") } as const;
	const party = { kind: "person", person: editor.person } as const;
	await things.setRole({ workspace: project, party, role: "editor", thing: machine, source, by: source }, context);
	const mark = join(dir, "hook-runs");
	const hook = `#!/bin/sh\ntouch "${mark}"; sleep 2\n`;
	writeFileSync(join(repo, ".git", "hooks", "post-checkout"), hook, { mode: 0o755 });
	const making = as(editor, async (ctx) =>
		(await ctx.get(Worktrees, { workspace: project, machine })).make(
			{ folder: path(repo), branch: "lost", from: "main" },
			ctx,
		),
	);
	const refused = assert.rejects(making, /noMake/);
	while (!existsSync(mark)) await sleep(30, context);
	await things.setRole({ workspace: project, party, role: "viewer", source, by: source }, context);
	await refused;
	assert.deepEqual(branches(), ["main"]);
	assert.equal(existsSync(worktree("lost")), false);
});

it("says why a folder can't be made, not that it is there", async () => {
	mkdirSync(`${repo}.worktrees`);
	chmodSync(`${repo}.worktrees`, 0o555);
	await assert.rejects(make("closed-off"), /gitFailed/);
	assert.deepEqual(branches(), ["main"]);
});

it("refuses a worktree on a branch without a commit, whose log git can't read", async () => {
	const { session } = await make("unborn");
	git(worktree("unborn"), "checkout", "--orphan", "fresh");
	await refuses(session, worktree("unborn"), /noCommitYet/);
});

it("reads a worktree's log of any length", async () => {
	const { session } = await make("long-log");
	const tree = worktree("long-log");
	const tip = git(tree, "rev-parse", "HEAD");
	const count = 30_000;
	const commits = Array.from({ length: count }, (_, i) => {
		return `commit refs/tmp/log\nmark :${i + 1}\ncommitter T <t@example.com> ${1700000000 + i} +0000\ndata 1\nx\nfrom ${tip}\n\n`;
	});
	const marks = join(dir, "marks");
	execFileSync("git", ["fast-import", "--quiet", `--export-marks=${marks}`], { cwd: repo, input: commits.join("") });
	git(repo, "update-ref", "-d", "refs/tmp/log");
	const shas = readFileSync(marks, "utf8")
		.trim()
		.split("\n")
		.map((line) => line.split(" ")[1]);
	const log = join(git(tree, "rev-parse", "--absolute-git-dir"), "logs", "HEAD");
	writeFileSync(log, shas.map((sha) => `${tip} ${sha} T <t@example.com> 1700000000 +0000\tcommit: x\n`).join(""));
	assert.equal((await look(session, tree)).loose.count, count);
});
