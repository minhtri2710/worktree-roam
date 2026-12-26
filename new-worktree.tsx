import { Button, Field, Form, Heading, Input, Stack, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	ErrorLine,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import { Worktrees } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./worktree.module.css";
import { useCheckout } from "./worktree.tsx";

/** "New session in a worktree": the form for project `workspace`. */
export function NewWorktreeView({ workspace }: WorkspaceViewProps) {
	const { t } = useMessages(messages);
	const nearest = useNearestDefaults(workspace);
	const start = nearest.kind === "ready" ? nearest.defaults?.location : undefined;
	return (
		<div className={styles.view}>
			<Stack align="stretch" gap="medium">
				<Heading level={2}>{t("newSession")}</Heading>
				{nearest.kind === "loading" ? null : nearest.kind === "failed" ? (
					<ErrorLine text={nearest.error} />
				) : start?.kind === "folder" ? (
					<NewWorktreeForm location={start.location} workspace={workspace} />
				) : (
					<Text>{t("noFolder")}</Text>
				)}
			</Stack>
		</div>
	);
}

function NewWorktreeForm({ workspace, location }: { readonly workspace: WorkspaceId; readonly location: Location }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useHeld(Worktrees, { workspace, machine: location.machine }, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const checkout = useCheckout(workspace, location, undefined);
	const action = useAction(held);
	const [branch, setBranch] = useState("");
	const [from, setFrom] = useState<string>();
	// The last refusal is about what was sent, not about what is typed since.
	const [edited, setEdited] = useState(false);
	if (hold.kind === "unavailable") return <Text>{t("noUse")}</Text>;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (held === undefined || checkout.kind === "loading") return null;
	if (checkout.kind === "failed") return <ErrorLine text={checkout.error} />;
	if (checkout.value === null) return <Text>{t("noRepository")}</Text>;
	const base = from ?? checkout.value.branch ?? "HEAD";
	const make = async () => {
		setEdited(false);
		const args = { folder: location.folder, branch: branch.trim(), from: base.trim() };
		const made = await action.run((ctx) => held.plain.make(args, ctx));
		if (made.kind === "done") links.open({ kind: "workspace", workspace: made.value.session });
	};
	return (
		<Form data-worktree-new="" onFormSubmit={() => void make()}>
			<Stack align="stretch" gap="medium">
				<Text>{t("intro")}</Text>
				<Field.Root name="branch">
					<Field.Label>{t("branch")}</Field.Label>
					<Input
						autoCapitalize="none"
						autoComplete="off"
						autoFocus
						onChange={(event) => {
							setBranch(event.currentTarget.value);
							setEdited(true);
						}}
						readOnly={action.pending}
						spellCheck={false}
						value={branch}
					/>
				</Field.Root>
				<Field.Root name="from">
					<Field.Label>{t("from")}</Field.Label>
					<Input
						autoCapitalize="none"
						autoComplete="off"
						onChange={(event) => {
							setFrom(event.currentTarget.value);
							setEdited(true);
						}}
						readOnly={action.pending}
						spellCheck={false}
						value={base}
					/>
					<Field.Description>{t("fromHint")}</Field.Description>
				</Field.Root>
				<ErrorLine text={edited ? undefined : action.error} />
				<Stack align="end">
					<Button disabled={branch.trim() === "" || base.trim() === ""} pending={action.pending} type="submit">
						{t("create")}
					</Button>
				</Stack>
			</Stack>
		</Form>
	);
}
