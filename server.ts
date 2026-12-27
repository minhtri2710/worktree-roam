import {
	allow,
	BACKGROUND_CONTEXT,
	type Context,
	constant,
	defineFacet,
	deny,
	PI_WORKSPACE,
	SelectionList,
	sessionOf,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime, serveSelections, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { foldersNow, PlaceFoldersOf, placeAccess } from "@earendil-works/pi-roam/v1/server/files";
import { type SessionSummary, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Worktrees } from "./contract.ts";
import { messages } from "./messages.ts";
import { worktreePlugin } from "./plugin.ts";
import { Checkout, refusal } from "./src/git.ts";

const Sessions = worktreePlugin.selection("sessions", { kinds: [SessionWorkspace], depth: "everything", sort: [] });

const NOT_A_PERSON = deny("worktree: people only");
const NO_USE = deny("worktree: Use on the machine only", messages.message("noUse"));

export default defineFacet((host) => {
	serveSelections(host, [Sessions]);

	host.serve(
		Worktrees,
		({ workspace, machine }, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);
			/** The sessions whose agents work in `folder` or below it, and whether one is at work now. */
			const sessionsIn = (checkout: Checkout, folder: string, context: Context) =>
				runtime.value.host.root(async (root) => {
					const all = await root.get(SelectionList, {
						screen: `${worktreePlugin.id("sessions")}:${uuidv7()}`,
						selection: Sessions.name,
						workspace: PI_WORKSPACE,
					});
					const watch = await all.list.watch(root);
					watch.start(async () => {});
					try {
						while (watch.value.moreAfter) await all.more(root);
						const found: { readonly session: WorkspaceId; readonly working: boolean }[] = [];
						for (const { row, summary } of watch.value.rows) {
							const session = row as WorkspaceId;
							const folders = await foldersNow(
								await root.get(PlaceFoldersOf, { workspace: session, machine }),
								root,
							);
							const inside = await Promise.all(folders.map((each) => checkout.within(each, folder)));
							if (!inside.includes(true)) continue;
							// `null`: it never ran.
							const ran = summary as SessionSummary | null;
							found.push({ session, working: ran !== null && (ran.run === "busy" || ran.busy > 0) });
						}
						return found;
					} finally {
						await watch.stop();
					}
				}, context);
			const find = async (folder: string, context: Context) => {
				const at = await reachMachine(things, keep.value, workspace, machine, context);
				if (at === undefined) throw refusal(messages.message("notReached"));
				return Checkout.at(at.env, folder, context);
			};
			const must = async (folder: string, context: Context) => {
				const found = await find(folder, context);
				if (found === undefined) throw refusal(messages.message("noRepository"));
				return found;
			};
			const look = async (checkout: Checkout, context: Context) => {
				const there = await sessionsIn(checkout, checkout.top, context);
				const others = there.map(({ session }) => session).filter((session) => session !== workspace);
				return { there, contents: await checkout.contents(others) };
			};
			return {
				checkout: async ({ folder }, ctx) => {
					const found = await find(folder, ctx);
					return found === undefined ? null : { branch: await found.branch(), ours: found.ours };
				},
				// Once begun, git goes on when the page is gone: half a worktree helps nobody.
				make: async ({ folder, branch, from }, ctx) => {
					const mayMake = async () => {
						const place = withTicks(await ctx.get(Workspace, { workspace }), "make");
						if (place === undefined) throw refusal(messages.message("noMake"));
						return place;
					};
					// Asked before git makes anything or runs a hook, and again after: the right may be gone by then.
					await mayMake();
					const checkout = await must(folder, BACKGROUND_CONTEXT);
					const made = await checkout.add(branch, from);
					try {
						const input = { location: { kind: "folder", location: { machine, folder: made.folder } } };
						const args = { kind: SessionWorkspace.name, name: branch, input };
						const session = await (await mayMake()).makeWorkspace(args, ctx);
						return { session: sessionOf(session.workspace) };
					} catch (error) {
						// The call may have ended after the session was there.
						if ((await sessionsIn(checkout, made.folder, BACKGROUND_CONTEXT)).length === 0) await made.undo();
						throw error;
					}
				},
				look: async ({ folder }, ctx) => (await look(await must(folder, ctx), ctx)).contents,
				remove: async ({ folder, seen }) => {
					const checkout = await must(folder, BACKGROUND_CONTEXT);
					const { there, contents } = await look(checkout, BACKGROUND_CONTEXT);
					if (there.some(({ working }) => working)) throw refusal(messages.message("working"));
					if (contents.seen !== seen) throw refusal(messages.message("changed"));
					await checkout.remove(contents);
					return null;
				},
			};
		},
		{
			admit: ({ workspace, machine }, principal, self) => {
				const caller = callerOfPrincipal(principal);
				if (caller.kind !== "person") return constant(NOT_A_PERSON);
				return self.derive([placeAccess({ workspace, machine }, caller, self)], ([access]) =>
					access.kind === "use" ? allow({}) : NO_USE,
				);
			},
		},
	);
});
