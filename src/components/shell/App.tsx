import { lazy, Suspense, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { closePage, usePage } from "../../lib/appActions";
import { quitSafely } from "../../lib/leaving";
import { appDrawn, appReady } from "../../lib/tauri/commands";
import { dbTakeSharedCredentialLink } from "../../lib/tauri/dbCommands";
import { useGlobalShortcuts } from "../../lib/useGlobalShortcuts";
import { useDbModalStore } from "../../state/dbModalStore";
import { useLanguageStore, useT } from "../../state/languageStore";
import { useLayoutStore } from "../../state/layoutStore";
import { useShortcutsStore } from "../../state/shortcutsStore";
import { useThemeStore } from "../../state/themeStore";
import { pushErrorToast } from "../../state/toastStore";
import { useUiStore } from "../../state/uiStore";
import { startUpdates } from "../../state/updateStore";
import { useWorkspaceStore } from "../../state/workspaceStore";
import { ConfirmModal } from "../common/ConfirmModal";
import { PromptPopover } from "../common/PromptPopover";
import { ScopeShareModal } from "../common/ScopeShareModal";
import { Spinner } from "../common/Spinner";
import { ErrorBoundary } from "./ErrorBoundary";
import { SessionPasswordDialog } from "./SessionPasswordDialog";
import { Rail } from "./Rail";
import { TextMenu } from "./TextMenu";
import { Toasts } from "./Toasts";
import { ToolPanel, ToolRail } from "./ToolPanel";
import { TopBar } from "./TopBar";

// Each on its own: the first paint waits for neither Monaco nor the brokers.
const DatabaseView = lazy(() => import("../db/DatabaseView").then((m) => ({ default: m.DatabaseView })));
const MessagingView = lazy(() => import("../messaging/MessagingView").then((m) => ({ default: m.MessagingView })));
const CommandPalette = lazy(() => import("./CommandPalette").then((m) => ({ default: m.CommandPalette })));
const SettingsDialog = lazy(() => import("./SettingsDialog").then((m) => ({ default: m.SettingsDialog })));

/** Takes the connection link that opened the app, or reached it while open, to the import dialog. */
async function takeLink(): Promise<void> {
  const link = await dbTakeSharedCredentialLink().catch(() => null);
  if (!link) return;
  closePage();
  useDbModalStore.getState().openDbModal({ kind: "importConnection", text: link });
}

export function App() {
  const [state, setState] = useState<"starting" | "ready" | { error: string }>("starting");

  useEffect(() => {
    void (async () => {
      try {
        // The words, colours and measures before anything is drawn with them; the rest can land after.
        await Promise.all([useLanguageStore.getState().init(), useThemeStore.getState().init(), useWorkspaceStore.getState().init(), useLayoutStore.getState().init()]);
        void useShortcutsStore.getState().init();
        void useUiStore.getState().init();
        setState("ready");
      } catch (e) {
        setState({ error: String(e) });
      }
    })();
  }, []);

  useEffect(() => {
    // Without a listener the close button would do nothing: the backend only waits for this window
    // once it has said it can answer.
    const stops = [
      listen("app:close-requested", () => void quitSafely().catch((e) => pushErrorToast(String(e)))),
      listen("db:connection-link", () => void takeLink()),
    ];
    void Promise.all(stops).then(() => appReady());
    void takeLink();
    return () => stops.forEach((stop) => void stop.then((off) => off()));
  }, []);

  useEffect(() => {
    if (state !== "starting") void appDrawn();
  }, [state]);

  useEffect(startUpdates, []);

  useGlobalShortcuts();

  return (
    <>
      {state === "starting" ? <div className="h-screen bg-[var(--cf-frame)]" /> : state === "ready" ? <Window /> : <StartFailure reason={state.error} />}
      <TextMenu />
    </>
  );
}

function StartFailure({ reason }: { reason: string }) {
  const t = useT();
  return (
    <div role="alert" className="flex h-screen items-center justify-center bg-[var(--cf-bg)] p-8">
      <p className="max-w-[560px] select-text whitespace-pre-wrap text-body">{t("app.failed", { reason })}</p>
      <ConfirmModal />
    </div>
  );
}

function Window() {
  const t = useT();
  const page = usePage();
  const messaging = page === "messaging";
  const tool = useLayoutStore((s) => s.tool);
  const settings = useUiStore((s) => s.settings);
  const palette = useUiStore((s) => s.palette);
  const waiting = (
    <div className="flex min-h-0 flex-1 items-center justify-center" role="status" aria-label={t("app.loading")}>
      <Spinner size={18} />
    </div>
  );
  return (
    <div className="flex h-screen overflow-hidden bg-[var(--cf-frame)] text-body text-[var(--cf-text)]">
      <Rail />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <div className="mb-1.5 flex min-h-0 flex-1">
          {/* The one frame: what is inside is told apart by straight lines. */}
          <div data-tool={(!page && tool) || undefined} className="flex min-w-0 flex-1 overflow-hidden rounded-xl border border-[var(--cf-border)] bg-[var(--cf-surface)]">
            {/* Kept mounted behind the brokers: its consoles, results and running statements are there. */}
            <main className={messaging ? "hidden" : "flex min-w-0 flex-1 flex-col"} inert={messaging}>
              <ErrorBoundary>
                <Suspense fallback={waiting}>
                  <DatabaseView />
                </Suspense>
              </ErrorBoundary>
            </main>
            {messaging && (
              <main className="flex min-w-0 flex-1 flex-col">
                <ErrorBoundary>
                  <Suspense fallback={waiting}>
                    <MessagingView />
                  </Suspense>
                </ErrorBoundary>
              </main>
            )}
            <ToolPanel />
          </div>
          <ToolRail />
        </div>
      </div>

      {palette && (
        <Suspense>
          <CommandPalette />
        </Suspense>
      )}
      {settings && (
        <Suspense>
          <SettingsDialog />
        </Suspense>
      )}
      <ScopeShareModal />
      <SessionPasswordDialog />
      <PromptPopover />
      <ConfirmModal />
      <Toasts />
    </div>
  );
}
