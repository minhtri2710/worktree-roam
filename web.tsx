import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { CallSplitIcon, pageHold, workspaceView } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { NewWorktree } from "./contract.ts";
import { messages } from "./messages.ts";
import { NewWorktreeView } from "./new-worktree.tsx";
import { worktreePlugin } from "./plugin.ts";
import { TitleBarWorktree, Worktree } from "./worktree.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	workspaceView(self, {
		id: NewWorktree,
		title: messages.message("newSession"),
		component: NewWorktreeView,
		kinds: [Project],
	});
	self.contribute(CodingRailActions, [
		{
			id: worktreePlugin.id("new"),
			title: messages.message("newSession"),
			order: 21,
			icon: CallSplitIcon,
			appliesTo: (row) => row.kind === "workspace" && row.workspaceKind === Project.name,
			run: async (row, _ctx, links) =>
				links.open({ kind: "workspace", workspace: row.workspace }, { kind: "view", view: NewWorktree }),
		},
	]);
	// The coding app draws no header items for the session it shows itself, so there it is an item of the title bar.
	pageHold(self, TitleBarWorktree);
	self.contribute(SessionParts, [{ slot: "header", part: worktreePlugin.id("worktree"), component: Worktree }]);
});
