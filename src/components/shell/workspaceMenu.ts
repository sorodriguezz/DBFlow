import { Pencil, Trash2 } from "lucide-react";
import { workspaceTile } from "../../lib/appActions";
import { switchWorkspace } from "../../lib/leaving";
import { confirmAction } from "../../state/confirmStore";
import { translate } from "../../state/languageStore";
import { promptAction } from "../../state/promptStore";
import { pushErrorToast } from "../../state/toastStore";
import { useWorkspaceStore } from "../../state/workspaceStore";
import type { Workspace } from "../../types/domain";
import type { MenuItem } from "../common/ContextMenu";

const complain = (e: unknown) => pushErrorToast(String(e));

async function rename({ id, name, color }: Workspace) {
  const anchor = workspaceTile(id);
  const next = anchor && (await promptAction(translate("app.workspaceName"), { anchor, initial: name, confirmLabel: translate("common.save") }));
  if (next && next !== name) await useWorkspaceStore.getState().update(id, next, color).catch(complain);
}

async function remove({ id, name }: Workspace) {
  if (!(await confirmAction(translate("settings.ws.deleteConfirm", { name }), true, translate("common.delete")))) return;
  const { workspaces, activeWorkspaceId } = useWorkspaceStore.getState();
  // Out of it first: that is what asks about its open transactions.
  const other = workspaces.find((one) => one.id !== id);
  if (!other || (id === activeWorkspaceId && !(await switchWorkspace(other.id)))) return;
  await useWorkspaceStore.getState().remove(id).catch(complain);
}

/** What can be done with a workspace, from its tile in the rail. */
export const workspaceMenu = (one: Workspace): MenuItem[] => [
  { label: translate("app.workspaceRename"), icon: Pencil, onClick: () => void rename(one) },
  { label: translate("settings.ws.delete"), icon: Trash2, danger: true, separated: true, disabled: useWorkspaceStore.getState().workspaces.length < 2, onClick: () => void remove(one) },
];
