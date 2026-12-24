import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  FileCode2,
  LayoutList,
  Loader2,
  Network,
  Plus,
  Table2,
  X,
} from "lucide-react";
import { Kbd, buttonClass, iconButtonClass } from "../common/Button";
import { LookPicker } from "../common/LookPicker";
import { ScrollStrip } from "../common/ScrollStrip";
import { Tooltip } from "../common/Tooltip";
import { docTabClass } from "../common/recipes";
import { HostKeyDialog } from "../common/HostKeyDialog";
import { DbExplorer } from "./DbExplorer";
import { FilesPage } from "./datafiles/FilesPage";
import { ConnectionPlace } from "./ConnectionPlace";
import { SqlConsolePanel } from "./SqlConsolePanel";
import { useDbModelSweep } from "./DocumentsView";
import { DataTabPanel } from "./DataTabPanel";
import { RecordsModal } from "./RecordsModal";
import { CellModal } from "./CellModal";
import { ChangesModal, ConfirmRunModal } from "./ReviewModals";
import { DdlPanel } from "./DdlPanel";
import { DocumentEditorModal } from "./DocumentEditorModal";
import { DiagramPanel } from "./DiagramPanel";
import { SchemaPanel } from "./SchemaPanel";
import { ConnectionModal } from "./ConnectionModal";
import { ImportConnectionDialog, ShareConnectionDialog } from "./ConnectionShareDialogs";
import { ImportCsvModal } from "./ImportCsvModal";
import { ParamsModal, SnippetsModal } from "./ConsoleModals";
import { SessionsModal } from "./SessionsModal";
import { ObjectSearchModal } from "./ObjectSearchModal";
import { TableDesignerModal } from "./TableDesignerModal";
import { BackupModal } from "./BackupModal";
import { FakeDataModal } from "./FakeDataModal";
import { SchemaCompareModal } from "./SchemaCompareModal";
import { ObjectFilterModal } from "./TableFilterModal";
import { DriverGallery } from "./DriverGallery";
import { DriverDownloadDialog } from "./DriverDownloadDialog";
import { ToolbarButton, nodeIcon } from "./dbChrome";
import { EngineBadge } from "./DbLogo";
import { EnvironmentChip, useConnectionEnvironment } from "./EnvironmentChip";
import {
  ensureDbStoreLoaded,
  leaveStaged,
  parseSpec,
  pendingCount,
  useDbStore,
  type DbTab,
} from "../../state/dbStore";
import { closeTabSafely } from "../../lib/leaving";
import { registerDbModalHost, useDbModalStore } from "../../state/dbModalStore";
import { useUiStore, useViewShown } from "../../state/uiStore";
import { DRAG_THRESHOLD, preventMiddleClickAutoscroll, setDragCursor } from "../../lib/pointerDrag";
import { useRowHoverStore } from "../../state/rowHoverStore";
import { useShortcutHandlers } from "../../lib/shortcutHandlers";
import { cycleId } from "./shortcutTargets";
import { useT } from "../../state/languageStore";
import { openPage } from "../../lib/appActions";
import { newConsoleHere } from "../../lib/db/newConsole";
import { useShortcutChord } from "../../lib/useShortcutHint";
import { ENVIRONMENT_COLOR, type DbConnectionRow, type DbKind } from "../../types/database";
import { driverEngineInfo, effectiveDriver, rowDriverId } from "../../lib/db/drivers";
import { useDriverStore } from "../../state/driverStore";

/** The workspace's panel, the tabs beside it and whichever panel the active one wants — or the data files,
 *  which take the place of all of it. */
export function DatabaseView() {
  const tabs = useDbStore((s) => s.tabs);
  const activeTabId = useDbStore((s) => s.activeTabId);
  const showingFiles = useDbStore((s) => s.section === "files");
  useDbModelSweep(useMemo(() => tabs.map((tab) => tab.id), [tabs]));
  const modal = useDbModalStore((s) => s.modal);
  const closeModal = useDbModalStore((s) => s.closeDbModal);
  const onScreen = useViewShown("data");

  useEffect(() => {
    void ensureDbStoreLoaded();
    // The drivers too: a connection made with a driver of the user's own is named and drawn from
    // its settings, and the explorer shows it before any dialog has had a reason to read them.
    void useDriverStore.getState().load();
  }, []);

  // The backend owns the sessions and opens and closes them without asking: every command dials
  // lazily, and the idle sweep expires. `ensureDbStoreLoaded` can't re-read that — it short-circuits
  // on the workspace it already loaded — so the view asks directly whenever it comes back into
  // sight. Both directions of drift matter, and the awkward one is a live session drawn as
  // disconnected: the row's menu then offers *Connect*, and the command that would release the
  // session isn't reachable at all. (The hide/show cycle is covered separately, by the
  // `app:foreground` listener in `dbStore`.)
  useEffect(() => {
    if (!onScreen) return;
    void useDbStore.getState().syncConnected();
  }, [onScreen]);

  useEffect(() => registerDbModalHost(), []);

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;

  /**
   * ⌘W closes the tab on show, and ⌃Tab / ⌃⇧Tab walk the strip.
   *
   * ⌘W used to be a `window` listener here, and it never ran: `editor.closeTab` is a registered
   * command bound ahead of this lazily-mounted view, and the listener bailed on the
   * `defaultPrevented` the dispatcher left behind. A handler for the same command, tied to this
   * view's element, is asked first whenever the database is what is on screen — and declines (the
   * key goes on to the editor) when there is no tab to close or a dialog is in front of it.
   */
  const rootRef = useRef<HTMLDivElement>(null);
  const activeDbTab = (): DbTab | null => {
    if (useDbModalStore.getState().modal !== null) return null;
    const store = useDbStore.getState();
    // While «Archivos de datos» has the screen the tabs are out of sight: ⌘W must not close one.
    if (store.section === "files") return null;
    return store.tabs.find((entry) => entry.id === store.activeTabId) ?? null;
  };
  const cycleTab = (step: 1 | -1) => {
    const store = useDbStore.getState();
    if (store.section === "files") return false;
    const next = cycleId(store.tabs.map((tab) => tab.id), store.activeTabId, step);
    if (!next) return false;
    store.setActiveTab(next);
  };
  useShortcutHandlers(
    {
      "editor.closeTab": () => {
        const tab = activeDbTab();
        if (!tab) return false;
        void closeTabSafely(tab);
      },
      "db.nextTab": () => cycleTab(1),
      "db.prevTab": () => cycleTab(-1),
    },
    { root: rootRef },
  );

  return (
    <>
      <div ref={rootRef} className="flex min-h-0 flex-1 overflow-hidden">
        {showingFiles ? (
          <FilesPage />
        ) : (
          <>
            <DbExplorer />
            <div className="cf-work flex min-w-0 flex-1 flex-col overflow-hidden border-l border-[var(--cf-border)]">
              <DbTabStrip />
              <div className="min-h-0 flex-1">
                {activeTab === null ? (
                  <DbEmptyState />
                ) : activeTab.kind === "console" ? (
                  <SqlConsolePanel tab={activeTab} />
                ) : activeTab.kind === "data" ? (
                  <DataTabPanel tab={activeTab} />
                ) : activeTab.kind === "diagram" ? (
                  <DiagramPanel tab={activeTab} />
                ) : activeTab.kind === "schema" ? (
                  <SchemaPanel tab={activeTab} />
                ) : (
                  <DdlPanel tab={activeTab} />
                )}
              </div>
              <DbExportsBar />
            </div>
          </>
        )}
      </div>

      {(modal?.kind === "newConnection" ||
        modal?.kind === "connection" ||
        modal?.kind === "connections" ||
        modal?.kind === "drivers") && (
        <ConnectionModal
          connectionId={modal.kind === "connection" ? modal.connectionId : null}
          newDriver={modal.kind === "newConnection" ? modal.driver : null}
          newGroup={modal.kind === "newConnection" ? modal.group ?? "" : ""}
          initialDriver={modal.kind === "drivers" ? modal.driverId ?? "" : undefined}
          onClose={closeModal}
        />
      )}
      {modal?.kind === "shareConnection" && <ShareFromTree connectionId={modal.connectionId} onClose={closeModal} />}
      {modal?.kind === "importConnection" && (
        <ImportConnectionDialog
          // Keyed on the text so a second link opened from outside while this is up replaces it.
          key={modal.text ?? ""}
          initialText={modal.text}
          group={modal.group}
          onImported={(id) => useDbStore.getState().selectConnection(id)}
          onClose={closeModal}
        />
      )}
      {/* Outside the modal slot on purpose: it opens *over* the connection dialog, from a failed
          test, and that dialog has to still be there when the key is trusted and the test reruns. */}
      <HostKeyDialog />
      {/* The same, for "this driver's files aren't downloaded": the test that asked reruns once
          they are. */}
      <DriverDownloadDialog />
      {modal?.kind === "objectFilter" && (
        <ObjectFilterModal
          connectionId={modal.connectionId}
          target={modal.target}
          onClose={closeModal}
        />
      )}
      {modal?.kind === "cell" && <CellModal modal={modal} onClose={closeModal} />}
      {modal?.kind === "importCsv" && (
        <ImportCsvModal
          connectionId={modal.connectionId}
          node={modal.node}
          columns={(() => {
            const tab = tabs.find((entry) => entry.id === modal.tabId);
            return tab?.kind === "data" ? tab.columns : [];
          })()}
          onClose={closeModal}
          onImported={() => {
            // The rows are in already, so this can't be undone: what is asked is only whether the
            // table is read again over edits that were waiting.
            const tabId = modal.tabId;
            void leaveStaged(tabId, "import").then((go) => {
              if (go) void useDbStore.getState().loadData(tabId);
            });
          }}
        />
      )}
      {modal?.kind === "document" && (
        <DocumentEditorModal modal={modal} onClose={closeModal} />
      )}
      {modal?.kind === "records" && <RecordsModal modal={modal} onClose={closeModal} />}
      {modal?.kind === "preview" && <ChangesModal key={modal.tabId} modal={modal} onClose={closeModal} />}
      {modal?.kind === "confirmRun" && <ConfirmRunModal modal={modal} onClose={closeModal} />}
      {modal?.kind === "params" && <ParamsModal params={modal.params} onRun={modal.onRun} onClose={closeModal} />}
      {modal?.kind === "snippets" && <SnippetsModal draft={modal.draft} onClose={closeModal} />}
      {modal?.kind === "sessions" && (
        <SessionsModal connectionId={modal.connectionId} database={modal.database} onClose={closeModal} />
      )}
      {modal?.kind === "objectSearch" && <ObjectSearchModal onClose={closeModal} />}
      {modal?.kind === "tableDesigner" && (
        <TableDesignerModal connectionId={modal.connectionId} node={modal.node} onClose={closeModal} />
      )}
      {modal?.kind === "backup" && (
        <BackupModal
          connectionId={modal.connectionId}
          database={modal.database}
          kind={connectionKind(modal.connectionId)}
          mode={modal.mode}
          onClose={closeModal}
        />
      )}
      {modal?.kind === "fakeData" && (
        <FakeDataModal
          connectionId={modal.connectionId}
          node={modal.node}
          onClose={closeModal}
          onOpenInConsole={(sql) => {
            useDbStore
              .getState()
              .newConsole(modal.connectionId, modal.node.database ?? undefined, modal.node.schema ?? undefined, sql);
            closeModal();
          }}
        />
      )}
      {modal?.kind === "schemaCompare" && (
        <SchemaCompareModal
          initial={{ connectionId: modal.connectionId, database: modal.database, schema: modal.schema }}
          onClose={closeModal}
          onOpenInConsole={(connectionId, database, sql) => {
            useDbStore.getState().newConsole(connectionId, database ?? undefined, undefined, sql);
            closeModal();
          }}
        />
      )}
    </>
  );
}

/** A connection's engine, for the dialogs that take it as a prop. */
function connectionKind(connectionId: string): DbKind {
  return useDbStore.getState().connections.find((c) => c.id === connectionId)?.kind ?? "postgres";
}

// ---------------------------------------------------------------------------
// Tab strip
// ---------------------------------------------------------------------------

function DbTabStrip() {
  const t = useT();
  const chord = useShortcutChord()("db.newConsole");
  const tabs = useDbStore((s) => s.tabs);
  const activeTabId = useDbStore((s) => s.activeTabId);
  const connections = useDbStore((s) => s.connections);
  const driverSettings = useDriverStore((s) => s.settings);
  const store = useDbStore.getState();

  // Which connection a tab belongs to is only ambiguous when more than one is open — and then it
  // is the most important thing on the tab, because `order_items` on staging and the same table on
  // production are the same string. So the name rides along only when it disambiguates something;
  // with a single connection it would be the same label repeated on every tab.
  const manyConnections = new Set(tabs.map((tab) => tab.connectionId)).size > 1;

  // Every tab the same width, the way a browser's are, rather than each one sized to its own name.
  // Table names run from `users` to `order_line_item_archive_2024`, and letting them set the
  // width means the strip's geometry changes every time you open one — the tab you were aiming for
  // has moved by the time you click. A fixed width costs a little space on the short names and buys
  // a strip whose positions hold still; the full name is in the tooltip either way. Two connections
  // put a second label on every tab, so the size that fits is a strip-wide answer, not a per-tab one.
  const width = manyConnections ? "w-[220px]" : "w-[180px]";

  // ── Reordering by drag, as the editor's strip does ────────────────────────────────────────
  // Pointer events by hand: Tauri's native drag handler swallows HTML5 drag-and-drop (see
  // `lib/pointerDrag`). Hover is tracked in JS for the same reason the editor's is — WebKit keeps
  // the hover flag on every tab a hand-rolled drag sweeps across (`rowHoverStore`).
  const stripRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  /** Set when a press turned into a drag, so the click after `pointerup` doesn't select the tab. */
  const suppressClickRef = useRef(false);
  const [dragging, setDragging] = useState<{ id: string; x: number; y: number } | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const hoveredKey = useRowHoverStore((s) => s.key);

  /** The gap nearest the pointer: before the first tab whose midpoint is right of it, or the end. */
  const gapAt = (clientX: number): number => {
    const els = Array.from(stripRef.current?.querySelectorAll<HTMLElement>("[data-cf-dbtab]") ?? []);
    const index = els.findIndex((el) => {
      const rect = el.getBoundingClientRect();
      return clientX < rect.left + rect.width / 2;
    });
    return index < 0 ? els.length : index;
  };

  const beginDrag = (e: React.PointerEvent<HTMLDivElement>, tabId: string) => {
    // Left button only; the middle one closes a tab.
    if (e.button !== 0) return;
    const from = { x: e.clientX, y: e.clientY };
    let started = false;
    let gap: number | null = null;
    const onMove = (ev: PointerEvent) => {
      if (!started) {
        if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < DRAG_THRESHOLD) return;
        started = true;
        suppressClickRef.current = true;
        setDragCursor(true);
        setDragging({ id: tabId, x: ev.clientX, y: ev.clientY });
      }
      // The label moves directly, not through state: a re-render per pointer move would stutter.
      if (ghostRef.current) ghostRef.current.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 12}px)`;
      // Only over the strip (with some slack above and below): let go elsewhere and nothing moves.
      const rect = stripRef.current?.getBoundingClientRect();
      const near = rect && ev.clientY >= rect.top - 24 && ev.clientY <= rect.bottom + 24;
      const next = near ? gapAt(ev.clientX) : null;
      if (next !== gap) {
        gap = next;
        setDropAt(next);
      }
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (!started) return;
      setDragCursor(false);
      setDragging(null);
      setDropAt(null);
      // A cancelled gesture lands nowhere.
      if (ev.type === "pointerup" && gap !== null) useDbStore.getState().moveTab(tabId, gap);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  // Where the bar is drawn: the gaps either side of the dragged tab would leave it where it is, so
  // they show nothing rather than promising a move.
  const draggedIndex = dragging ? tabs.findIndex((tab) => tab.id === dragging.id) : -1;
  const shownDrop = dropAt !== null && dropAt !== draggedIndex && dropAt !== draggedIndex + 1 ? dropAt : null;
  const dropBar = <div className="my-1 w-0.5 shrink-0 rounded-full bg-[var(--cf-accent-fill)]" />;
  const draggedTab = dragging ? tabs.find((tab) => tab.id === dragging.id) : null;

  return (
    <div className="flex h-10 shrink-0 items-center border-b border-[var(--cf-border)] pl-1.5">
      <ScrollStrip ref={stripRef} role="tablist" row="items-center gap-1">
      {tabs.map((tab, index) => {
        const connection = connections.find((c) => c.id === tab.connectionId);
        const driver = connection ? effectiveDriver(rowDriverId(connection), driverSettings) : null;
        const engine = connection ? driverEngineInfo(driver, connection.kind) : null;
        const active = tab.id === activeTabId;
        const Icon =
          tab.kind === "console"
            ? FileCode2
            : tab.kind === "ddl"
              ? nodeIcon("routine")
              : tab.kind === "diagram"
                ? Network
                : tab.kind === "schema"
                  ? LayoutList
                  : Table2;
        const dirty =
          (tab.kind === "console" && tab.dirty) ||
          (tab.kind === "data" && pendingCount(tab) > 0);
        const hoverKey = `dbtab:${tab.id}`;
        const hovered = !active && !dragging && hoveredKey === hoverKey;
        return (
          <Fragment key={tab.id}>
          {shownDrop === index && dropBar}
          <div
            role="tab"
            aria-selected={active}
            data-cf-dbtab={tab.id}
            onPointerDown={(e) => beginDrag(e, tab.id)}
            onPointerEnter={() => useRowHoverStore.getState().enter(hoverKey)}
            onPointerLeave={() => useRowHoverStore.getState().leave(hoverKey)}
            onClick={() => {
              // Swallows the click the browser fires after a drag's `pointerup`.
              if (suppressClickRef.current) {
                suppressClickRef.current = false;
                return;
              }
              store.setActiveTab(tab.id);
            }}
            // Always in the tooltip, even when the strip has room to say it: hovering is how you
            // check "which server am I about to run this on" without moving the mouse to the
            // toolbar.
            title={connection ? `${connection.name} · ${tab.name}` : tab.name}
            // Cancels the middle button's *default* (Windows/Linux autoscroll) so the `auxclick`
            // below is all that press does — see `preventMiddleClickAutoscroll`.
            // The left button's default is press-and-sweep text selection, which a drag must not do;
            // preventing it here rather than on `pointerdown` keeps the click that follows.
            onMouseDown={(e) => {
              if (e.button === 0) e.preventDefault();
              else preventMiddleClickAutoscroll(e);
            }}
            onAuxClick={(e) => {
              // Middle click closes, like every other tab strip in the app.
              if (e.button === 1) void closeTabSafely(tab);
            }}
            className={docTabClass(active, `${width} relative cursor-default select-none ${hovered ? "cf-row-hover" : ""} ${
              dragging?.id === tab.id ? "opacity-40" : ""
            }`).replace(/(^|\s)hover:\S+/g, "$1")}
          >
            {/* The connection's environment, before anything else on the tab. */}
            {(() => {
              const env = connection ? parseSpec(connection)?.environment : "";
              return env === "dev" || env === "test" || env === "prod" ? (
                <span
                  aria-hidden
                  className="pointer-events-none -ml-1 h-4 w-1 shrink-0 rounded-full"
                  style={{ background: ENVIRONMENT_COLOR[env] }}
                />
              ) : null;
            })()}
            {connection && engine && <EngineBadge kind={connection.kind} driver={driver} label={engine.label} />}
            <Icon size={14} className="shrink-0 text-[var(--cf-text-faint)]" />
            {/* Italic as well as the dot: unsaved is never said by a colour alone. */}
            <span className={`min-w-0 truncate ${manyConnections ? "max-w-[118px] shrink-0" : "flex-1"} ${dirty ? "italic" : ""}`}>{tab.name}</span>
            {manyConnections && connection && (
              <span className="min-w-0 flex-1 truncate text-meta opacity-70">
                {connection.name}
              </span>
            )}
            {/* One slot for two marks: the unsaved dot at rest, the close button on hover. */}
            <span className="relative flex h-[22px] w-[22px] shrink-0 items-center justify-center">
              {dirty && (
                <span
                  title={t("db.unsaved")}
                  aria-label={t("db.unsaved")}
                  className="h-[7px] w-[7px] rounded-full bg-[var(--cf-accent-fill)] group-hover/doctab:hidden"
                />
              )}
              <button
                // A press on the close button is not the start of a drag.
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  void closeTabSafely(tab);
                }}
                title={t("db.closeTab")}
                aria-label={t("db.closeTab")}
                className={iconButtonClass({
                  size: "xs",
                  className: "absolute inset-0 opacity-0 group-hover/doctab:opacity-100 focus-visible:opacity-100",
                })}
              >
                <X size={13} />
              </button>
            </span>
          </div>
          </Fragment>
        );
      })}
      {shownDrop === tabs.length && dropBar}
      </ScrollStrip>
      {/* Right after the last tab, and still there when they fill the strip. */}
      {connections.length > 0 && (
        <Tooltip label={t("db.newConsole")} trailing={chord ? <Kbd>{chord}</Kbd> : undefined} side="bottom">
          <button type="button" onClick={newConsoleHere} aria-label={t("db.newConsole")} className={iconButtonClass({ size: "sm", className: "ml-1" })}>
            <Plus size={16} />
          </button>
        </Tooltip>
      )}
      <div className="ml-auto flex h-full shrink-0 items-center pl-1.5">
        <ConnectionPlace />
      </div>
      {/* Portalled to `body` so the strip's `overflow` can't clip it, and `pointer-events-none` so
          it never sits between the pointer and the tabs it is measured against. */}
      {dragging &&
        draggedTab &&
        createPortal(
          <div
            ref={ghostRef}
            style={{ transform: `translate(${dragging.x + 12}px, ${dragging.y + 12}px)` }}
            className="pointer-events-none fixed left-0 top-0 z-[100] flex max-w-[260px] items-center gap-1.5 rounded-md border border-[var(--cf-accent)] bg-[var(--cf-surface-raised)] px-2 py-1 text-note text-[var(--cf-text)] shadow-[var(--cf-shadow)]"
          >
            <span className="truncate">{draggedTab.name}</span>
          </div>,
          document.body,
        )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

/** No tab open: the connections, one press from a console, and the ways to get another one. */
function DbEmptyState() {
  const t = useT();
  const connections = useDbStore((s) => s.connections);
  const openModal = useDbModalStore((s) => s.openDbModal);
  const [choosing, setChoosing] = useState(false);
  const settled = useDbStore((s) => s.workspaceId !== null && !s.loading);
  const first = connections.length === 0;

  // Until the saved connections are read, "connect your first database" would be a guess.
  if (!settled) return null;
  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-[780px] flex-col justify-center gap-7 px-8 py-10">
        <div className="flex flex-col gap-2">
          <h1 className="text-hero font-bold leading-[1.08] tracking-[-0.025em] [text-wrap:balance]">{t(first ? "db.start.first" : "db.start.title")}</h1>
          <p className="max-w-[52ch] text-title leading-relaxed text-[var(--cf-text-muted)]">{t(first ? "db.start.firstBody" : "db.start.body")}</p>
        </div>
        {!first && (
          <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(210px,1fr))]">
            {connections.map((connection) => (
              <ConsoleChoice key={connection.id} connection={connection} />
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setChoosing(true)} className={buttonClass({ variant: "primary", size: "lg" })}>
            <Plus size={16} />
            {t("db.newConnection")}
          </button>
          {first && (
            <button type="button" onClick={() => openModal({ kind: "newConnection", driver: "sqlite" })} className={buttonClass({ size: "lg" })}>
              {t("db.start.sqlite")}
            </button>
          )}
          <button type="button" onClick={() => openPage("files")} className={buttonClass({ size: "lg" })}>
            {t("db.start.files")}
          </button>
          <button type="button" onClick={() => useUiStore.getState().openSettings("transfer")} className={buttonClass({ variant: "ghost", size: "lg" })}>
            {t("db.start.import")}
          </button>
        </div>
        {first && (
          <div className="border-t border-[var(--cf-border)] pt-5">
            <LookPicker layoutId="start-look" />
          </div>
        )}
      </div>

      {choosing && (
        <DriverGallery
          onPick={(driver) => openModal({ kind: "newConnection", driver })}
          onManage={() => openModal({ kind: "drivers" })}
          onImport={() => openModal({ kind: "importConnection" })}
          onClose={() => setChoosing(false)}
        />
      )}
    </div>
  );
}

function ConsoleChoice({ connection }: { connection: DbConnectionRow }) {
  const driverSettings = useDriverStore((s) => s.settings);
  const environment = useConnectionEnvironment(connection.id);
  const driver = effectiveDriver(rowDriverId(connection), driverSettings);
  const engine = driverEngineInfo(driver, connection.kind).label;
  return (
    <button
      type="button"
      onClick={() => useDbStore.getState().newConsole(connection.id)}
      title={connection.name}
      className="flex min-w-0 flex-col items-start gap-4 rounded-xl p-3.5 text-left shadow-[inset_0_0_0_1.5px_var(--cf-border)] transition-shadow duration-100 hover:shadow-[inset_0_0_0_2px_var(--cf-accent-fill)]"
    >
      <span className="flex w-full items-center justify-between">
        <EngineBadge kind={connection.kind} driver={driver} label={engine} size={24} />
        <EnvironmentChip environment={environment} />
      </span>
      <span className="flex w-full min-w-0 flex-col">
        <span className="truncate text-title font-semibold">{connection.name}</span>
        <span className="truncate text-note text-[var(--cf-text-muted)]">{engine}</span>
      </span>
    </button>
  );
}

/**
 * The exports writing every row to a file, while they run: the file, the rows so far, and a way to
 * stop. Apart from the tab that started one, because the tab can be closed or left and the export
 * carries on — it reads on a session of its own. Nothing is drawn when nothing is running.
 */
function DbExportsBar() {
  const t = useT();
  const exports = useDbStore((s) => s.exports);
  if (exports.length === 0) return null;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[var(--cf-border)] px-3 py-1">
      {exports.map((job) => (
        <span key={job.runId} className="flex items-center gap-1.5 text-note text-[var(--cf-text-muted)]">
          <Loader2 size={11} className="animate-spin" />
          <span className="max-w-[200px] truncate text-[var(--cf-text)]" title={job.label}>
            {job.label}
          </span>
          <span className="tabular-nums">{t("db.exportingRows", { rows: job.rows.toLocaleString() })}</span>
          <ToolbarButton onClick={() => void useDbStore.getState().cancelExport(job.runId)} title={t("db.cancel")}>
            <X size={11} />
          </ToolbarButton>
        </span>
      ))}
    </div>
  );
}

/** The share dialog for a connection in the tree — gone, with the dialog, if the row is deleted. */
function ShareFromTree({ connectionId, onClose }: { connectionId: string; onClose: () => void }) {
  const row = useDbStore((s) => s.connections.find((c) => c.id === connectionId) ?? null);
  useEffect(() => {
    if (!row) onClose();
  }, [row, onClose]);
  return row ? <ShareConnectionDialog row={row} onClose={onClose} /> : null;
}
