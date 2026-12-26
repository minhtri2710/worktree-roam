// A session's worktree: its branch in the title bar; a press asks for its removal, naming first what is in it.
import { Button } from "@earendil-works/elanor-react";
import type { SessionId, Static, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	CallSplitIcon,
	ConfirmSheet,
	useAction,
	useHeld,
	useMessages,
	usePageView,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useEffectEvent, useState } from "react";
import { type Checkout, type Contents, type Named, Worktrees } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./worktree.module.css";

type Read =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly value: Static<typeof Checkout> | null };

const ACTIVITY = ["activity"] as const;

/** The checkout `location` is in, read again when `moment` changes. */
export function useCheckout(workspace: WorkspaceId, location: Location, moment: unknown): Read {
	const { machine, folder } = location;
	const hold = useHeld(Worktrees, { workspace, machine }, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const [read, setRead] = useState<Read>({ kind: "loading" });
	const ask = useEffectEvent(() => action.overlap((ctx) => held!.plain.checkout({ folder }, ctx)));
	const ready = held !== undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: what is read depends on the folder and the moment.
	useEffect(() => {
		if (!ready) return;
		let shown = true;
		void ask().then((result) => {
			if (shown) setRead(result.kind === "done" ? { kind: "ready", value: result.value } : result);
		});
		return () => {
			shown = false;
		};
	}, [ready, folder, moment]);
	return read;
}

/** The worktree of the session the page shows, in the title bar. */
export function TitleBarWorktree() {
	const page = usePageView();
	const place = page.kind === "app" || page.kind === "target" ? page.path.at(-1) : undefined;
	if (place?.kind !== SessionWorkspace.name) return null;
	const session = place.workspace as SessionId;
	return <Worktree key={session} session={session} />;
}

/** Session `session`'s worktree; nothing where it works elsewhere, or for one who may not use the machine. */
function Worktree({ session }: { readonly session: SessionId }) {
	const where = useConversationLocation(session, undefined);
	const location = where.kind === "ready" ? where.chosen : null;
	return location === null ? null : (
		<WorktreeAt key={`${location.machine} ${location.folder}`} location={location} session={session} />
	);
}

function WorktreeAt({ session, location }: { readonly session: SessionId; readonly location: Location }) {
	const { t } = useMessages(messages);
	const hold = useHeld(Worktrees, { workspace: session, machine: location.machine }, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	// An agent may change the branch: read again after each of its turns.
	const activity = useWorkspace(session, ACTIVITY);
	const turn = activity.kind === "ready" ? JSON.stringify(activity.held.data.activity.summary) : "";
	const [removed, setRemoved] = useState(false);
	const checkout = useCheckout(session, location, turn);
	const action = useAction(held);
	const [contents, setContents] = useState<Contents>();
	const [refused, setRefused] = useState<string>();
	if (held === undefined || removed || checkout.kind !== "ready" || checkout.value?.ours !== true) return null;
	const { folder } = location;
	const branch = checkout.value.branch ?? t("detached");
	const look = async () => {
		const looked = await action.run((ctx) => held.plain.look({ folder }, ctx));
		if (looked.kind === "done") setContents(looked.value);
		if (looked.kind === "failed") setRefused(looked.error);
	};
	return (
		<>
			<TitleBarItem>
				<Button
					aria-haspopup="dialog"
					aria-label={t("openRemove", branch)}
					className={styles.branch}
					data-worktree=""
					hierarchy="tertiary"
					iconStart={<CallSplitIcon />}
					onClick={() => void look()}
					pending={action.pending}
				>
					<span className={styles.name}>{branch}</span>
				</Button>
			</TitleBarItem>
			{refused === undefined ? null : (
				<ConfirmSheet
					act={t("lookAgain")}
					danger={false}
					data={{ "data-worktree-refused": "" }}
					onClose={() => setRefused(undefined)}
					onConfirm={async (ctx) => setContents(await held.plain.look({ folder }, ctx))}
					text={<span className={styles.path}>{refused}</span>}
					title={t("refusedTitle")}
				/>
			)}
			{contents === undefined ? null : (
				<ConfirmSheet
					act={t("remove")}
					data={{ "data-worktree-remove": "" }}
					onClose={() => setContents(undefined)}
					onConfirm={async (ctx) => {
						await held.plain.remove({ folder, seen: contents.seen }, ctx);
						setRemoved(true);
					}}
					text={<span className={styles.path}>{t("removeText", contents.path)}</span>}
					title={t("removeTitle")}
				>
					<div className={styles.contents}>
						<Names title={t("uncommitted", contents.uncommitted.count)} {...contents.uncommitted} />
						<Names title={t("ignored", contents.ignored.count)} {...contents.ignored} />
						<Names title={t("hidden", contents.hidden.count)} {...contents.hidden} />
						<Names title={t("loose", contents.loose.count)} {...contents.loose} />
						<Names title={t("unpushed", contents.unpushed.count)} {...contents.unpushed} />
						{contents.branch === null ? null : <p>{t("branchStays", contents.branch)}</p>}
						{contents.others === 0 ? null : <p>{t("others", contents.others)}</p>}
					</div>
				</ConfirmSheet>
			)}
		</>
	);
}

function Names({ title, count, names }: Named & { readonly title: string }) {
	const { t } = useMessages(messages);
	if (count === 0) return null;
	return (
		<section aria-label={title}>
			<p>{title}</p>
			<ul>
				{names.map((name) => (
					<li key={name}>{name}</li>
				))}
				{count > names.length ? <li>{t("more", count - names.length)}</li> : null}
			</ul>
		</section>
	);
}
