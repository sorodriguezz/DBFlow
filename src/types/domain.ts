/** Where a saved row shows: its own workspace, every workspace, or the ones it was shared with. */
export type RowScope = "workspace" | "global" | "shared";

export interface Workspace {
  id: string;
  name: string;
  color: string;
}

export type ThemePreference = "light" | "dark" | "system";
