import { worktreePlugin } from "./plugin.ts";

export const messages = worktreePlugin.messages({
	en: {
		newSession: "New session in a worktree",
		intro: "The session gets a new branch in a folder of its own, beside the project's. Changes you haven't committed stay in the project's folder.",
		branch: "New branch",
		from: "Start from",
		fromHint: "A branch, a tag or a commit",
		create: "Create session",
		noFolder: "This project has no folder, or you may not see it.",
		noUse: "You may not use this project's machine.",
		noMake: "You may not make a session in this project.",
		noRepository: "This project's folder is in no git repository.",
		detached: "No branch",
		openRemove: (branch: string) => `Worktree on ${branch}`,
		removeTitle: "Remove this worktree?",
		removeText: (path: string) =>
			`This deletes the folder ${path}. Its files can't be brought back: they don't go to the Trash. Stop programs that run in the folder first. This session can't work there afterwards.`,
		branchStays: (branch: string) => `The branch ${branch} and its commits stay.`,
		remove: "Remove worktree",
		uncommitted: (count: number) => `Not committed, will be deleted: ${count}`,
		ignored: (count: number) => `Ignored by git, will be deleted: ${count}`,
		hidden: (count: number) => `Hidden from git's list of changes, may hold edits, will be deleted: ${count}`,
		loose: (count: number) => `Commits on no branch, will be lost: ${count}`,
		unpushed: (count: number) => `Commits not pushed, only on this machine: ${count}`,
		others: (count: number) =>
			count === 1 ? "Another session works in this folder." : `${count} other sessions work in this folder.`,
		more: (count: number) => `and ${count} more`,
		gitFailed: (words: string) => `Git: ${words}`,
		notReached: "The machine can't be reached.",
		badBranch: (branch: string) => `${branch} is no name for a branch.`,
		branchThere: (branch: string) => `The branch ${branch} exists already. Choose another name.`,
		noCommit: (from: string) => `There is no commit ${from}.`,
		folderThere: (path: string) => `${path} is there already. Choose another name.`,
		submodule: "A git submodule can't have worktrees here.",
		notOurs: "This folder is no worktree made here.",
		changed: "Something changed there since you looked. Close this and look again.",
		working: "An agent works in this folder. Stop it first.",
		refusedTitle: "This worktree can't be removed now",
		lookAgain: "Look again",
		underWay:
			"Git is in the middle of a rebase, merge, cherry-pick, revert, am or bisect there. Finish or abort it first.",
		noCommitYet: "The branch checked out there has no commit yet. Commit, or check out another branch, first.",
		holdsRepository: (path: string) =>
			`There is another git repository in ${path}. Its commits would be deleted too. Move it away, or remove the worktree with git yourself.`,
	},
});
