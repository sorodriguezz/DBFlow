import { useDbModalStore } from "../../state/dbModalStore";
import { useDbStore } from "../../state/dbStore";

/** Opens a console where the user is: on the connection of the tab on screen, else the one chosen in the
 *  tree, else the only one there is. With several and none of those, on the one they say. */
export function newConsoleHere(): void {
  const { tabs, activeTabId, selectedConnectionId, connections, newConsole } = useDbStore.getState();
  const known = (id: string | null | undefined) => (connections.some((one) => one.id === id) ? id : null);
  const id = known(tabs.find((tab) => tab.id === activeTabId)?.connectionId) ?? known(selectedConnectionId) ?? (connections.length === 1 ? connections[0].id : null);
  if (id) newConsole(id);
  else useDbModalStore.getState().openDbModal({ kind: "connections" });
}
