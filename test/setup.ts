// A real git repository in a temp folder with a remote, and a project on it, for the server's and the page's cases.
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type PagePerson, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";

export const git = (cwd: string, ...args: string[]) =>
	execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** A temp folder with the repository `repo`, its one commit pushed to `remote.git`. */
export function makeRepository(): { readonly dir: string; readonly repo: string } {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "worktree-")));
	const repo = join(dir, "repo");
	git(dir, "init", "--bare", "-b", "main", "remote.git");
	git(dir, "init", "-b", "main", "repo");
	git(repo, "config", "user.name", "T");
	git(repo, "config", "user.email", "t@example.com");
	writeFileSync(join(repo, "a.txt"), "one\n");
	writeFileSync(join(repo, ".gitignore"), ".env\nbuild/\n");
	git(repo, "add", ".");
	git(repo, "commit", "-m", "first");
	git(repo, "remote", "add", "origin", join(dir, "remote.git"));
	git(repo, "push", "origin", "main");
	return { dir, repo };
}

export function thisDevice(server: Pick<TestServer, "host">): Promise<MachineId> {
	return server.host.root(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: ThisDevice.name });
		return (await until(thing, (id) => id !== "", within("This device", ctx))) as MachineId;
	}, context);
}

export function makeProject(server: Pick<TestServer, "host">, owner: PagePerson, folder: string): Promise<WorkspaceId> {
	return server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const args = {
			workspace: await things.pi({}, ctx),
			name: "Shop",
			input: { folder: folder as FolderPath },
			by,
		};
		return (await makeWorkspace(things, Project, args, ctx)).workspace;
	}, context);
}

export function makeSession(
	server: Pick<TestServer, "host">,
	owner: PagePerson,
	workspace: WorkspaceId,
	machine: MachineId,
	folder: string,
	input: object = {},
): Promise<SessionId> {
	return server.host.root(async (ctx) => {
		const location = { kind: "folder", location: { machine, folder: folder as FolderPath } } as const;
		const args = {
			workspace,
			name: "Other",
			input: { ...input, location },
			by: { kind: "person", person: owner.person } as const,
		};
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace);
	}, context);
}
