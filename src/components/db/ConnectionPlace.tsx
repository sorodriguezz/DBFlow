import { useMemo } from "react";
import { Lock } from "lucide-react";
import { effectiveDriver, rowDriverId } from "../../lib/db/drivers";
import { useDriverStore } from "../../state/driverStore";
import { parseSpec, useDbStore } from "../../state/dbStore";
import { useT } from "../../state/languageStore";
import { engineInfo } from "../../types/database";
import { Tooltip } from "../common/Tooltip";
import { EngineBadge } from "./DbLogo";
import { useConnectionEnvironment } from "./EnvironmentChip";

const TINT = {
  prod: "bg-[var(--cf-prod)] font-semibold text-white",
  test: "bg-[color-mix(in_oklab,var(--cf-warning)_15%,transparent)] font-medium text-[var(--cf-warning)]",
} as const;

/**
 * Where the next statement would run, at the end of the tabs: the connection, its environment and what
 * is out of the ordinary about it — read-only, or a transaction left open. Production is solid red:
 * where a statement lands is not a detail to look for.
 */
export function ConnectionPlace() {
  const t = useT();
  const tab = useDbStore((s) => s.tabs.find((entry) => entry.id === s.activeTabId) ?? null);
  const connectionId = useDbStore((s) => tab?.connectionId ?? s.selectedConnectionId ?? "");
  const connection = useDbStore((s) => s.connections.find((c) => c.id === connectionId));
  const connected = useDbStore((s) => s.connected.includes(connectionId));
  const environment = useConnectionEnvironment(connectionId);
  const drivers = useDriverStore((s) => s.settings);
  // A console says its own, with the buttons that end it. A grid or a diagram never holds one, but one left
  // open in a console of the same connection is what its reads and writes would be waiting for.
  const transaction = useDbStore((s) => {
    if (tab?.kind === "console") return "none";
    const others = Object.entries(s.transactions).filter(([key]) => key.startsWith(`${connectionId}|`));
    return others.find(([, state]) => state !== "none")?.[1] ?? "none";
  });
  const config = useMemo(() => (connection ? parseSpec(connection) : null), [connection]);
  if (!connection) return null;

  const engine = engineInfo(connection.kind);
  const database = (tab?.kind === "console" ? tab.database : tab?.node.database) || config?.database || "";
  const schema = (tab?.kind === "console" ? tab.schema : tab?.node.schema) || "";
  const facts = [
    database && `${t("app.status.catalog")}: ${database}`,
    schema && `${t("app.status.schema")}: ${schema}`,
    t(config?.read_only ? "app.status.readOnly" : "app.status.readWrite"),
    t(connected ? "app.status.connected" : "app.status.disconnected"),
  ].filter(Boolean);
  const tint = environment === "prod" || environment === "test" ? TINT[environment] : "";

  return (
    <div role="group" aria-label={t("app.status.connection")} className="flex h-full shrink-0 items-center gap-1.5 border-l border-[var(--cf-border)] px-1.5">
      {transaction !== "none" && (
        <span role="status" className="shrink-0 rounded-md bg-[color-mix(in_oklab,var(--cf-warning)_15%,transparent)] px-2 py-1 text-note font-medium text-[var(--cf-warning)]">
          {t(transaction === "open" ? "app.status.txOpen" : "app.status.txAborted")}
        </span>
      )}
      <Tooltip label={connection.name} description={facts.join(" · ")} side="bottom">
        <div tabIndex={-1} className={`flex h-7 max-w-[clamp(140px,20vw,280px)] items-center gap-1.5 rounded-lg px-2 text-body ${tint}`}>
          <span className={`flex shrink-0 items-center justify-center ${tint ? "h-5 w-5 rounded-[5px] bg-white" : ""}`}>
            <EngineBadge kind={connection.kind} driver={effectiveDriver(rowDriverId(connection), drivers)} label={engine.label} size={14} />
          </span>
          <span className="min-w-0 truncate">{connection.name}</span>
          {environment && <span className={`shrink-0 ${tint ? "" : "text-[var(--cf-text-muted)]"}`}>· {t(`app.env.${environment}`)}</span>}
          {config?.read_only && <Lock size={12} aria-hidden className="shrink-0" />}
        </div>
      </Tooltip>
    </div>
  );
}
