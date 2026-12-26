// Git worktrees on a machine, for a person with Use on it. Nothing is stored: a worktree is this plugin's when it is in the
// folder `<main checkout>.worktrees`.
import {
	arr,
	bool,
	int,
	method,
	nul,
	obj,
	Server,
	SessionId,
	type Static,
	str,
	TypedPath,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { worktreePlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** How many files or commits of a kind a removal names. */
export const NAMED_MAX = 200;

/** Files or commits: how many, and the first `NAMED_MAX` by name. */
export const Named = obj({ count: int(), names: arr(str()) });
export type Named = Static<typeof Named>;

export const Checkout = obj({
	/** `null`: a detached HEAD. */
	branch: union([str(), nul()]),
	/** Whether it is a worktree of this plugin. */
	ours: bool(),
});

/** What is in a worktree that a removal would delete, or that is nowhere else yet. */
export const Contents = obj({
	path: str(),
	branch: union([str(), nul()]),
	uncommitted: Named,
	ignored: Named,
	/** Files git was told to pass over (`--skip-worktree`, `--assume-unchanged`): it doesn't say whether they changed. */
	hidden: Named,
	/** Commits of its HEAD that are on no remote. */
	unpushed: Named,
	/** Commits made here that no branch has or had: only the worktree's own log knows them. */
	loose: Named,
	/** How many other sessions work there. */
	others: int(),
	/** What `remove` takes as proof that the person saw this. */
	seen: str(),
});
export type Contents = Static<typeof Contents>;

export const Worktrees = worktreePlugin.remote("worktrees", {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** The checkout `folder` is in; `null`: none. */
		checkout: method(obj({ folder: TypedPath }), union([Checkout, nul()])),
		/** Makes a branch from commit `from`, its worktree, and a session in it below `workspace`. */
		make: method(
			obj({ folder: TypedPath, branch: str({ min: 1, max: 200 }), from: str({ min: 1, max: 200 }) }),
			obj({ session: SessionId }),
		),
		look: method(obj({ folder: TypedPath }), Contents),
		/** Removes the worktree while it is as `look` answered it; the branch stays. */
		remove: method(obj({ folder: TypedPath, seen: str() })),
	},
});

/** The page with the form of a new worktree, a view of projects. */
export const NewWorktree = worktreePlugin.view("new");
