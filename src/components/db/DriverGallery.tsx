import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ClipboardPaste, Database, Download, Search, Settings2 } from "lucide-react";
import { Modal } from "../common/Modal";
import { buttonClass } from "../common/Button";
import { fieldClass } from "../common/recipes";
import { DriverGlyph } from "./DbLogo";
import { GROUP_LABELS } from "./DriverMenu";
import { availableHere, driverSections, isJvmDriver, searchDrivers, type DriverDef } from "../../lib/db/drivers";
import { driverReadiness, useAllDrivers, useDriverStore } from "../../state/driverStore";
import { useT } from "../../state/languageStore";

/**
 * "Which database?" with the room the start screen has for it: the ones most people came for as
 * cards, everything else in columns under them. `DriverMenu` asks the same question in the space of
 * a menu, where there is a tree or a form beside it to keep in sight.
 */
export function DriverGallery({ onPick, onManage, onImport, onClose }: { onPick: (driverId: string) => void; onManage: () => void; onImport: () => void; onClose: () => void }) {
  const t = useT();
  const drivers = useAllDrivers();
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  /** The one Enter picks. None until something is typed or an arrow is pressed. */
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void useDriverStore.getState().load();
  }, []);
  useEffect(() => setActive(searching ? 0 : -1), [query, searching]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-row="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const sections = useMemo(() => {
    const offered = drivers.filter((def) => availableHere(def));
    return searching ? [{ group: null, drivers: searchDrivers(offered, query) }] : driverSections(offered);
  }, [drivers, query, searching]);
  const rows = sections.flatMap((section) => section.drivers);

  const leave = (then: () => void) => {
    onClose();
    then();
  };

  /** Up and down go to what is drawn above or below: cards and columns don't share a width. */
  const vertical = (down: boolean) => {
    const boxes = [...(listRef.current?.querySelectorAll("[data-row]") ?? [])].map((row) => row.getBoundingClientRect());
    const from = boxes[active];
    if (!from) return setActive(down ? 0 : -1);
    const ahead = boxes.filter((box) => (down ? box.top >= from.bottom - 1 : box.bottom <= from.top + 1));
    const line = down ? Math.min(...ahead.map((box) => box.top)) : Math.max(...ahead.map((box) => box.top));
    const near = ahead.filter((box) => Math.abs(box.top - line) < 2).sort((a, b) => Math.abs(a.left - from.left) - Math.abs(b.left - from.left))[0];
    if (near) setActive(boxes.indexOf(near));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") vertical(e.key === "ArrowDown");
    // Sideways belongs to the text while there is some.
    else if (e.key === "ArrowRight" && !searching) setActive((index) => Math.min(rows.length - 1, index + 1));
    else if (e.key === "ArrowLeft" && !searching) setActive((index) => Math.max(0, index - 1));
    else if (e.key === "Enter") {
      const def = rows[active];
      if (def) leave(() => onPick(def.id));
    } else return;
    e.preventDefault();
  };

  let index = -1;
  return (
    <Modal
      icon={Database}
      title={t("db.whichEngine")}
      width="max-w-[760px]"
      height="h-[min(640px,80vh)]"
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <button type="button" onClick={() => leave(onImport)} className={buttonClass({ variant: "ghost", size: "sm" })}>
            <ClipboardPaste size={13} />
            {t("db.share.importAction")}
          </button>
          <button type="button" onClick={() => leave(onManage)} className={buttonClass({ variant: "ghost", size: "sm" })}>
            <Settings2 size={13} />
            {t("db.drivers.manage")}
          </button>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="relative shrink-0 px-5 pb-3 pt-4">
          <Search size={14} className="pointer-events-none absolute left-8 top-[26px] text-[var(--cf-text-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t("db.drivers.searchAll", { n: rows.length || drivers.length })}
            aria-label={t("db.drivers.search")}
            spellCheck={false}
            autoComplete="off"
            className={fieldClass({ className: "h-[36px] w-full pl-9" })}
          />
        </div>
        <div ref={listRef} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-5 pt-1">
          {rows.length === 0 && <p className="py-3 text-body text-[var(--cf-text-muted)]">{t("db.drivers.noMatch", { query: query.trim() })}</p>}
          {sections.map(({ group, drivers: listed }) => (
            <section key={group ?? "found"}>
              {group && <h3 className="mb-2 text-note font-semibold text-[var(--cf-text-muted)]">{t(GROUP_LABELS[group])}</h3>}
              <div className={group === "popular" ? "grid grid-cols-4 gap-2" : "grid grid-cols-3 gap-x-2 gap-y-0.5"}>
                {listed.map((def) => {
                  index += 1;
                  const row = index;
                  return <Choice key={def.id} def={def} card={group === "popular"} row={row} active={row === active} onHover={() => setActive(row)} onPick={() => leave(() => onPick(def.id))} />;
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </Modal>
  );
}

function Choice({ def, card, row, active, onHover, onPick }: { def: DriverDef; card: boolean; row: number; active: boolean; onHover: () => void; onPick: () => void }) {
  const t = useT();
  const overview = useDriverStore((s) => s.overview);
  const settings = useDriverStore((s) => s.settings);
  const ready = driverReadiness(def, overview, settings);
  const downloads = isJvmDriver(def) && !(ready.files && ready.runtime) && !ready.manual;
  return (
    <button
      type="button"
      data-row={row}
      onMouseMove={active ? undefined : onHover}
      onClick={onPick}
      title={downloads ? `${def.name} · ${t("db.drivers.needsDownload")}` : def.name}
      className={
        card
          ? `relative flex min-w-0 flex-col items-center gap-2.5 rounded-xl px-2 pb-3 pt-4 text-body font-medium text-[var(--cf-text)] transition-shadow duration-100 ${active ? "shadow-[inset_0_0_0_2px_var(--cf-accent-fill)]" : "shadow-[inset_0_0_0_1.5px_var(--cf-border)]"}`
          : `flex min-w-0 items-center gap-2.5 rounded-md px-2 py-[7px] text-left text-body text-[var(--cf-text)] ${active ? "bg-[var(--cf-hover)]" : ""}`
      }
    >
      <DriverGlyph driver={def} size={card ? 34 : 18} />
      <span className={card ? "max-w-full truncate" : "min-w-0 flex-1 truncate"}>{def.name}</span>
      {downloads && <Download size={12} aria-label={t("db.drivers.needsDownload")} className={`shrink-0 text-[var(--cf-text-faint)] ${card ? "absolute right-2.5 top-2.5" : ""}`} />}
    </button>
  );
}
