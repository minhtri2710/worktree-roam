// Git for the worktrees of sessions, on ideas of swarm-roam's src/git.ts. Every worktree is in `<main checkout>.worktrees`,
// beside the repository: inside it, agents would read the main checkout's AGENTS.md too.
import { createHash } from "node:crypto";
import { type Context, invalid, type MessageData } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { type Contents, NAMED_MAX, type Named } from "../contract.ts";
import { messages } from "../messages.ts";

const TIMEOUT_S = 600;
/** The branches' log entries one command takes as arguments. */
const LOG_MAX = 10_000;
/** The entries of the worktree's own log beside them: more arguments than a machine takes would fail the command. */
const VISITED_MAX = 5_000;
/** What git keeps in a worktree's own git folder while an operation is under way; some hold work, as an autostash. */
const UNDER_WAY = [
	...["rebase-merge", "rebase-apply", "MERGE_HEAD", "MERGE_AUTOSTASH"],
	...["CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer", "BISECT_LOG"],
];

export const refusal = (message: MessageData) => invalid("args", `worktree: ${message.key}`, { message });

async function exec(env: ExecutionEnv, cwd: string, command: readonly string[], context: Context) {
	let stdout = "";
	let stderr = "";
	const ran = await env.exec(
		command,
		{
			cwd,
			timeout: TIMEOUT_S,
			env: { GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
			onOutput: (text, _context, { stream }) => {
				if (stream === "stdout") stdout += text;
				else stderr += text;
			},
		},
		context,
	);
	if (!ran.ok) throw refusal(messages.message("gitFailed", ran.error.message));
	return { ok: ran.value.exitCode === 0, stdout, stderr: stderr.trim() };
}

const lines = (text: string) => text.split("\n").filter((line) => line !== "");

function named(names: readonly string[]): Named {
	return { count: names.length, names: names.slice(0, NAMED_MAX) };
}

/** A checkout of a git repository. */
export class Checkout {
	readonly #env: ExecutionEnv;
	readonly #context: Context;
	/** Its top folder, and the asked folder below it (`""`: the top). */
	readonly top: string;
	readonly #prefix: string;
	/** The folder of the repository's worktrees made here. */
	readonly #folder: string;
	readonly #main: string;

	private constructor(env: ExecutionEnv, context: Context, top: string, prefix: string, main: string) {
		this.#env = env;
		this.#context = context;
		this.top = top;
		this.#prefix = prefix;
		this.#main = main;
		this.#folder = `${main}.worktrees/`;
	}

	/** The checkout `folder` is in; `undefined`: none. */
	static async at(env: ExecutionEnv, folder: string, context: Context): Promise<Checkout | undefined> {
		const found = await env.exists(folder, context);
		if (!found.ok || !found.value) return undefined;
		const top = await exec(env, folder, ["git", "rev-parse", "--show-toplevel"], context);
		if (!top.ok) {
			if (top.stderr.includes("not a git repository")) return undefined;
			throw refusal(messages.message("gitFailed", top.stderr));
		}
		const asked = async (...args: string[]) => {
			const { ok, stdout, stderr } = await exec(env, folder, ["git", ...args], context);
			if (!ok) throw refusal(messages.message("gitFailed", stderr));
			return stdout;
		};
		const [first = ""] = (await asked("worktree", "list", "--porcelain", "-z")).split("\0");
		const prefix = (await asked("rev-parse", "--show-prefix")).replace(/\n$/, "");
		return new Checkout(env, context, top.stdout.replace(/\n$/, ""), prefix, first.slice("worktree ".length));
	}

	#run(cwd: string, args: readonly string[]) {
		return exec(
			this.#env,
			cwd,
			["git", "-c", "core.fsmonitor=false", "-c", "log.showSignature=false", ...args],
			this.#context,
		);
	}

	async #git(cwd: string, ...args: string[]): Promise<string> {
		const { ok, stdout, stderr } = await this.#run(cwd, args);
		if (!ok) throw refusal(messages.message("gitFailed", stderr));
		return stdout;
	}

	get ours(): boolean {
		return this.top.startsWith(this.#folder) && !this.top.slice(this.#folder.length).includes("/");
	}

	/**
	 * Whether `path` is `folder` or below it on this machine, also where one is spelled otherwise or leads there by a
	 * link; yes where the machine can't tell.
	 */
	async within(path: string, folder: string): Promise<boolean> {
		const below = (one: string, other: string) => `${one}/`.startsWith(`${other}/`);
		if (below(path, folder)) return true;
		// The file system's own spelling.
		const real = await this.#env.canonicalPath(path, this.#context);
		const top = await this.#env.canonicalPath(folder, this.#context);
		if (!real.ok) return real.error.code !== "not_found" && real.error.code !== "not_directory";
		return !top.ok || below(real.value, top.value);
	}

	async branch(): Promise<string | null> {
		const { ok, stdout } = await this.#run(this.top, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
		return ok ? stdout.trim() : null;
	}

	/**
	 * Makes `branch` from commit `from` and its worktree. Answers the folder to work in, as deep in it as the asked one,
	 * and `undo`. A failure undoes what this call made, and nothing else.
	 */
	async add(branch: string, from: string) {
		if ((await this.#git(this.top, "rev-parse", "--show-superproject-working-tree")).trim() !== "")
			throw refusal(messages.message("submodule"));
		const ref = `refs/heads/${branch}`;
		if (/^(-|HEAD$|@$)/.test(branch) || !(await this.#run(this.top, ["check-ref-format", ref])).ok)
			throw refusal(messages.message("badBranch", branch));
		const commit = await this.#run(this.top, [
			"rev-parse",
			"--verify",
			"--quiet",
			"--end-of-options",
			`${from}^{commit}`,
		]);
		if (!commit.ok) throw refusal(messages.message("noCommit", from));
		const sha = commit.stdout.trim();
		if ((await this.#run(this.top, ["rev-parse", "--verify", "--quiet", ref])).ok)
			throw refusal(messages.message("branchThere", branch));

		const path = this.#folder + branch.replaceAll("/", "-");
		const parent = await this.#env.createDir(this.#folder, { recursive: true }, this.#context);
		if (!parent.ok) throw refusal(messages.message("gitFailed", parent.error.message));
		// `mkdir` and `git branch` fail for what is there already, so what is undone below is this call's own.
		const folder = await exec(this.#env, this.#main, ["mkdir", path], this.#context);
		if (!folder.ok)
			throw refusal(
				folder.stderr.includes("File exists")
					? messages.message("folderThere", path)
					: messages.message("gitFailed", folder.stderr),
			);
		let branched = false;
		const undo = async () => {
			await this.#run(this.#main, ["worktree", "remove", "--force", path]);
			await exec(this.#env, this.#main, ["rmdir", path], this.#context);
			if (branched) await this.#run(this.#main, ["update-ref", "-d", ref, sha]);
		};
		try {
			await this.#git(this.top, "branch", "--no-track", branch, sha);
			branched = true;
			await this.#git(this.top, "worktree", "add", path, branch);
			const deep = await this.#env.exists(`${path}/${this.#prefix}`, this.#context);
			return { folder: deep.ok && deep.value ? `${path}/${this.#prefix}`.replace(/\/$/, "") : path, undo };
		} catch (error) {
			await undo();
			throw error;
		}
	}

	async #has(path: string): Promise<boolean> {
		const found = await this.#env.exists(path, this.#context);
		if (!found.ok) throw refusal(messages.message("gitFailed", found.error.message));
		return found.value;
	}

	/** Refuses where a removal would delete work that `contents` can't name. */
	async #check(): Promise<void> {
		if (!this.ours) throw refusal(messages.message("notOurs"));
		// Git reads no log of a branch without a commit, so what the worktree had before can't be named.
		if (!(await this.#run(this.top, ["rev-parse", "--verify", "--quiet", "HEAD"])).ok)
			throw refusal(messages.message("noCommitYet"));
		const own = (await this.#git(this.top, "rev-parse", "--absolute-git-dir")).replace(/\n$/, "");
		for (const name of UNDER_WAY) if (await this.#has(`${own}/${name}`)) throw refusal(messages.message("underWay"));
		// Submodules' repositories, also of those not checked out now.
		if (await this.#has(`${own}/modules`)) throw refusal(messages.message("holdsRepository", `${own}/modules`));
		const names = ["(", "-name", ".git", "-prune", "-o", "-name", "HEAD", ")"];
		const inside = await exec(
			this.#env,
			this.top,
			["find", this.top, "-mindepth", "2", ...names, "-print0"],
			this.#context,
		);
		if (!inside.ok) throw refusal(messages.message("gitFailed", inside.stderr));
		for (const path of inside.stdout.split("\0").filter((each) => each !== "")) {
			const folder = path.slice(0, path.lastIndexOf("/"));
			// A bare repository has no `.git`, but these three.
			const bare = async () => (await this.#has(`${folder}/objects`)) && (await this.#has(`${folder}/refs`));
			if (path.endsWith("/.git") || (await bare())) throw refusal(messages.message("holdsRepository", folder));
		}
	}

	/** Files here that `git status` was told to pass over: `--skip-worktree`, `--assume-unchanged`. */
	async #hidden(): Promise<Named> {
		const flagged = (await this.#git(this.top, "ls-files", "-v", "-z"))
			.split("\0")
			.filter((entry) => /^[a-zS] /.test(entry))
			.map((entry) => entry.slice(2));
		// A sparse checkout flags every file it leaves out.
		const here = await Promise.all(flagged.map((name) => this.#has(`${this.top}/${name}`)));
		return named(flagged.filter((_name, index) => here[index]));
	}

	/** What a removal would delete here, or leave on this machine alone. */
	async contents(others: readonly string[]): Promise<Contents> {
		await this.#check();
		// Each option also undoes a setting of the person's that would hide files.
		const status = await this.#git(
			this.top,
			...["status", "--porcelain", "-z", "--ignored", "--untracked-files=normal"],
			...["--no-renames", "--ignore-submodules=none"],
		);
		const entries = status.split("\0").filter((entry) => entry !== "");
		const files = (ignored: boolean) =>
			named(entries.filter((entry) => entry.startsWith("!!") === ignored).map((entry) => entry.slice(3)));
		const head = (await this.#git(this.top, "rev-parse", "HEAD")).trim();
		const branch = await this.branch();
		const hidden = await this.#hidden();
		const loose = await this.#loose(head);
		const unpushed = ["HEAD", "--not", "--remotes"];
		return {
			path: this.top,
			branch,
			uncommitted: files(false),
			ignored: files(true),
			hidden,
			unpushed: {
				count: Number(await this.#git(this.top, "rev-list", "--count", ...unpushed)),
				names: lines(await this.#git(this.top, "log", "--format=%h %s", `--max-count=${NAMED_MAX}`, ...unpushed)),
			},
			loose,
			others: others.length,
			seen: createHash("sha256")
				.update(JSON.stringify([head, branch, status, hidden, loose, others]))
				.digest("hex"),
		};
	}

	/** The commits only this worktree's own log and refs have, which go with it. */
	async #loose(head: string): Promise<Named> {
		const visited = lines(await this.#git(this.top, "reflog", "show", "--format=%H", "HEAD"));
		const own = lines(
			await this.#git(
				this.top,
				"for-each-ref",
				"--format=%(objectname)",
				"refs/worktree",
				"refs/bisect",
				"refs/rewritten",
			),
		);
		// Read in the main checkout, which doesn't know this worktree's own refs.
		const tips = lines(await this.#git(this.#main, "log", "-g", "--branches", "--format=%H"));
		const kept = ["--not", "--glob=refs/*", ...new Set(tips.slice(0, LOG_MAX))];
		const seen = [...new Set([head, ...visited, ...own])];
		const loose = new Set<string>();
		for (let at = 0; at < seen.length; at += VISITED_MAX) {
			const some = seen.slice(at, at + VISITED_MAX);
			for (const line of lines(await this.#git(this.#main, "log", "--format=%h %s", ...some, ...kept)))
				loose.add(line);
		}
		return named([...loose]);
	}

	/** Removes this worktree, which holds what `contents` says; its branch stays. */
	async remove({ uncommitted }: Contents): Promise<void> {
		const plain = await this.#run(this.#main, ["worktree", "remove", this.top]);
		if (plain.ok) return;
		// `--force` turns off all of git's checks: only where its one objection is the files the person saw.
		if (uncommitted.count === 0 || !plain.stderr.includes("contains modified or untracked files"))
			throw refusal(messages.message("gitFailed", plain.stderr));
		await this.#git(this.#main, "worktree", "remove", "--force", this.top);
	}
}
