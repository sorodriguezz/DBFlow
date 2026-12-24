import { useEffect } from "react";
import { FilePlus2, FolderPlus } from "lucide-react";
import { ensureDataFilesLoaded } from "../../../state/dataFilesStore";
import { useT } from "../../../state/languageStore";
import { useLayoutStore } from "../../../state/layoutStore";
import { ResizeHandle } from "../../common/ResizeHandle";
import { explorerClass } from "../../common/recipes";
import { Page } from "../../shell/Page";
import { ToolbarButton } from "../dbChrome";
import { DataFilesPanel } from "./DataFilesPanel";
import { DataFilesSidebar, pickDataFile, pickDataFolder } from "./DataFilesSidebar";

const WIDTH_MIN = 220;
const WIDTH_MAX = 520;

/** «Archivos de datos», in the whole body: files are not connections, so they are not among them. */
export function FilesPage() {
  const t = useT();
  const width = useLayoutStore((s) => s.sizes.dbSidebarWidth);
  const { setSize, commitSize } = useLayoutStore.getState();
  useEffect(() => ensureDataFilesLoaded(), []);
  return (
    <Page
      title={t("datafiles.title")}
      actions={
        <>
          <ToolbarButton size="sm" onClick={() => void pickDataFile()} title={t("datafiles.openFile")} description={t("datafiles.openFileHint")}>
            <FilePlus2 size={15} />
          </ToolbarButton>
          <ToolbarButton size="sm" onClick={() => void pickDataFolder()} title={t("datafiles.openFolder")} description={t("datafiles.openFolderHint")}>
            <FolderPlus size={15} />
          </ToolbarButton>
        </>
      }
    >
      <div className="flex min-h-0 flex-1">
        <aside style={{ width, maxWidth: "32vw" }} className={`${explorerClass} select-none overflow-hidden`}>
          <DataFilesSidebar />
        </aside>
        <ResizeHandle
          axis="x"
          seamless
          value={width}
          min={WIDTH_MIN}
          max={WIDTH_MAX}
          onChange={(value) => setSize("dbSidebarWidth", value)}
          onCommit={(value) => commitSize("dbSidebarWidth", value)}
        />
        <div className="min-w-0 flex-1 border-l border-[var(--cf-border)]">
          <DataFilesPanel />
        </div>
      </div>
    </Page>
  );
}
