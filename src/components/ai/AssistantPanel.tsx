import { memo, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowUp, Check, Copy, CornerDownLeft, Eraser, MessageSquareCode, Play, Plus, Square } from "lucide-react";
import { reachOf } from "../../lib/aiEngine";
import { ASSISTANT_FOCUS, takeAssistantFocus } from "../../lib/appActions";
import { insertInConsole } from "../../lib/db/consoleEditor";
import { newConsoleHere } from "../../lib/db/newConsole";
import { useAiConsentStore } from "../../state/aiConsentStore";
import { PROVIDER_LABEL, useAiSettingsStore } from "../../state/aiSettingsStore";
import { useDbStore, type DbAiTurn, type DbConsoleAi, type DbConsoleTab } from "../../state/dbStore";
import { useT } from "../../state/languageStore";
import { useLayoutStore } from "../../state/layoutStore";
import { buttonClass } from "../common/Button";
import { Checkbox } from "../common/Checkbox";
import { Markdown } from "../common/Markdown";
import { Spinner } from "../common/Spinner";
import { ToolbarButton } from "../db/dbChrome";
import { ToolFrame } from "../shell/ToolFrame";
import { AiProviderChip } from "./AiProviderChip";
import { EnginePicker } from "./EnginePicker";

const UNSAID: DbConsoleAi = { question: "", messages: [], running: false, runId: null, error: null };

/**
 * A conversation with the database of the console on screen (⌘I). Each console has its own, and it is
 * kept while the panel is closed or shows something else.
 *
 * The engine never touches the database. The schema is read by this app's own driver on the Rust side
 * and put on stdin, and a proposed statement is only ever *offered*: the buttons under it go through the
 * editor and the console's own guards, so "run it" is no way around the `DELETE`-without-`WHERE` refusal
 * or the connection's read-only flag.
 */
export function AssistantPanel() {
  const t = useT();
  const tab = useDbStore((s) => s.tabs.find((entry) => entry.id === s.activeTabId) ?? null);
  const some = useDbStore((s) => s.connections.length > 0);
  const consoleId = tab?.kind === "console" ? tab.id : null;
  useEffect(() => {
    if (consoleId) useDbStore.getState().openConsoleAi(consoleId);
  }, [consoleId]);

  if (tab?.kind === "console") return <Conversation tab={tab} ai={tab.ai ?? UNSAID} />;
  return (
    <ToolFrame title={t("settings.assistant")} extra={<AiProviderChip />}>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-body leading-relaxed text-[var(--cf-text-muted)]">{t("db.aiNeedsConsole")}</p>
        {some && (
          <button type="button" onClick={newConsoleHere} className={buttonClass({ variant: "secondary" })}>
            <Plus size={14} />
            {t("db.newConsole")}
          </button>
        )}
      </div>
    </ToolFrame>
  );
}

/**
 * One turn on screen: what was asked, or what came back and what can be done with it.
 *
 * Split out of the panel because the two roles are genuinely different objects — a question is a
 * line of text, an answer is Markdown with a statement under it and three things you can do to
 * that statement — and because a transcript re-renders on every token of the run in flight while
 * the turns behind it have not changed.
 */
const AiTurn = memo(function AiTurn({
  turn,
  onInsert,
  onReplace,
  onRun,
}: {
  turn: DbAiTurn;
  onInsert: (text: string) => void;
  onReplace: (text: string) => void;
  onRun: (text: string) => void;
}) {
  const t = useT();
  const [copied, setCopied] = useState(false);

  const copy = (text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  if (turn.role === "user") {
    return (
      // The question, right-aligned and in a tinted bubble — the one convention every chat shares,
      // and the cheapest way to tell two speakers apart down a narrow column without a label per
      // turn. `whitespace-pre-wrap` because a pasted query keeps its own lines.
      <div className="flex justify-end px-2.5">
        <p className="max-w-[92%] whitespace-pre-wrap break-words rounded-lg rounded-br-sm bg-[var(--cf-accent-soft)] px-2.5 py-1.5 leading-relaxed text-[var(--cf-text)]">
          {turn.text}
        </p>
      </div>
    );
  }

  return (
    <div className="px-2.5">
      <Markdown
        source={turn.text}
        className="cf-markdown-preview"
      />
      {turn.query && (
        // The three things a proposed statement is for. Not hidden behind the last turn: scrolling
        // back to the query from four questions ago and being able to insert *that* one is most of
        // why the transcript is kept at all.
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => onInsert(turn.query as string)}
            className={buttonClass({ variant: "secondary" })}
          >
            <CornerDownLeft size={10} />
            {t("db.aiInsert")}
          </button>
          <button
            onClick={() => onReplace(turn.query as string)}
            className={buttonClass({ variant: "secondary" })}
          >
            {t("db.aiReplace")}
          </button>
          {/* Puts it in the editor *and* runs it — the two clicks this panel was making everybody
              do in sequence. Still through the console, so the `DELETE` with no `WHERE` guard and
              the read-only flag apply exactly as they do to anything typed by hand. */}
          <button
            onClick={() => onRun(turn.query as string)}
            className={buttonClass({ variant: "secondary" })}
          >
            <Play size={10} />
            {t("db.aiRun")}
          </button>
          <button
            onClick={() => copy(turn.query as string)}
            className={buttonClass({ variant: "secondary" })}
          >
            {copied ? <Check size={10} /> : <Copy size={10} />}
            {t("db.copy")}
          </button>
        </div>
      )}
      {/* What the answer was based on. A model that names a table you don't have is nearly always a
          model that was shown a different scope than the one you meant, so the count and the
          truncation warning belong next to the answer, not in a log. */}
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-meta text-[var(--cf-text-muted)]">
        {turn.schemaTruncated && (
          <span className="text-[var(--cf-warning)]">{t("db.aiSchemaTruncated")}</span>
        )}
        {turn.tablesSeen !== undefined && t("db.aiTablesSeen", { count: turn.tablesSeen })}
      </div>
    </div>
  );
});

function Conversation({ tab, ai }: { tab: DbConsoleTab; ai: DbConsoleAi }) {
  const t = useT();
  const width = useLayoutStore((s) => s.sizes.dbAiWidth);
  const store = useDbStore.getState();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  // Asked for by its key, its icon or a question, the caret goes to the field. Changing console with the
  // panel open does not take it from the editor.
  useEffect(() => {
    const focus = () => {
      if (takeAssistantFocus()) inputRef.current?.focus();
    };
    focus();
    window.addEventListener(ASSISTANT_FOCUS, focus);
    return () => window.removeEventListener(ASSISTANT_FOCUS, focus);
  }, []);

  // The box grows with what is in it rather than standing two lines tall while empty. A pasted
  // statement is what actually makes this field tall, and 160px is where it stops growing and
  // starts scrolling — past that it would be eating the transcript it is asking about.
  useEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    field.style.height = "0px";
    field.style.height = `${Math.min(field.scrollHeight, 160)}px`;
  }, [ai.question, width]);

  // Follows the conversation down. Keyed on the turn count and on `running`, which are the two
  // moments something is added to the bottom — not on every render, which would fight a user
  // scrolled up reading an earlier answer.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [ai.messages.length, ai.running]);

  const run = (sql: string) => void useDbStore.getState().runConsole(tab.id, sql);
  const replace = (sql: string) => store.updateConsole(tab.id, { body: sql, dirty: true });

  /** Nothing said yet — the transcript is a centred pitch rather than a column with one line at the
   *  top of it. Also what picks the composer's placeholder. */
  const idle = ai.messages.length === 0 && !ai.running;
  const off = useAiSettingsStore((s) => s.settings?.config.provider === "off");

  return (
    <ToolFrame
      title={t("settings.assistant")}
      extra={<AiProviderChip />}
      actions={
        // Emptying the transcript without closing the panel: the next question is answered against it, so
        // one that has wandered onto another table is a cost.
        ai.messages.length > 0 && (
          <ToolbarButton size="sm" onClick={() => store.clearConsoleAi(tab.id)} title={t("db.aiClearChat")}>
            <Eraser size={15} />
          </ToolbarButton>
        )
      }
    >
      <div
        ref={scrollerRef}
        className={`min-h-0 flex-1 space-y-3 overflow-y-auto py-2.5 ${
          idle ? "flex flex-col justify-center" : ""
        }`}
      >
        {idle && off && <EnginePicker />}
        {idle && !off && (
          // What the panel is for, centred in the column it is about to fill. Who answers is in the head.
          <div className="flex shrink-0 flex-col items-center gap-2 px-5 text-center">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cf-accent-soft)]">
              <MessageSquareCode size={14} />
            </span>
            <p className="text-note leading-relaxed text-[var(--cf-text-muted)]">
              {t("db.aiPlaceholder")}
            </p>
          </div>
        )}

        {ai.messages.map((turn, at) => (
          <AiTurn
            key={at}
            turn={turn}
            onInsert={insertInConsole}
            onReplace={replace}
            onRun={run}
          />
        ))}

        {ai.running && (
          <div className="flex items-center gap-1.5 px-2.5 text-note text-[var(--cf-text-muted)]">
            <Spinner />
            {t("db.aiThinking")}
          </div>
        )}

        {ai.error && !ai.running && (
          <div className="mx-2.5 flex items-start gap-1.5 rounded-md border border-[var(--cf-danger)] px-2 py-1.5 text-note text-[var(--cf-danger)]">
            <AlertTriangle size={12} className="mt-[2px] shrink-0" />
            <span className="min-w-0 break-words">{ai.error}</span>
          </div>
        )}
      </div>

      {/* One field, with its button on its own lower edge. */}
      <div className="shrink-0 border-t border-[var(--cf-border)] p-2">
        <div className="rounded-lg border border-[var(--cf-field-border)] bg-[var(--cf-field)]">
          <textarea
            ref={inputRef}
            data-ai-input="inline"
            rows={1}
            value={ai.question}
            placeholder={
              ai.messages.length > 0 ? t("db.aiFollowUp") : t("db.aiComposerPlaceholder")
            }
            onChange={(e) => store.setConsoleAiQuestion(tab.id, e.target.value)}
            onKeyDown={(e) => {
              // An IME's own Enter confirms the composition; it is not a question being sent.
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              // Enter asks, ⇧Enter is a newline — the shape of every chat box, and the one that
              // keeps a pasted query on its own lines.
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void store.askConsoleAi(tab.id);
              }
              if (e.key === "Escape") {
                e.preventDefault();
                useLayoutStore.getState().setTool(null);
              }
            }}
            className="block max-h-[160px] w-full resize-none bg-transparent px-2.5 pb-1 pt-2 text-body leading-[18px] text-[var(--cf-text)] outline-none placeholder:text-[var(--cf-text-muted)]"
          />
          <div className="flex items-center gap-1.5 px-2 pb-1.5">
            <span className="flex-1" />
            {ai.running ? (
              <button
                onClick={() => void store.cancelConsoleAi(tab.id)}
                title={t("db.cancel")}
                aria-label={t("db.cancel")}
                className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md border border-[var(--cf-danger)] text-[var(--cf-danger)] hover:bg-[var(--cf-danger)]/10"
              >
                <Square size={9} />
              </button>
            ) : (
                <button
                  onClick={() => void store.askConsoleAi(tab.id)}
                  disabled={!ai.question.trim()}
                  title={t("db.aiAsk")}
                  aria-label={t("db.aiAsk")}
                  className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md bg-[var(--cf-accent-fill)] text-[var(--cf-on-accent)] hover:bg-[color-mix(in_oklab,var(--cf-accent-fill)_86%,var(--cf-text))] disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <ArrowUp size={12} />
                </button>
            )}
          </div>
        </div>
        <AiDisclosure scope={tab.schema || (tab.database.split(/[\\/]/).pop() ?? "")} />
      </div>
    </ToolFrame>
  );
}

/** Where a question goes, always in sight; what it carries and the two parts that are the user's to add, on opening it. */
function AiDisclosure({ scope }: { scope: string }) {
  const t = useT();
  const { sendEditor, sendOutcome, setSendEditor, setSendOutcome } = useAiConsentStore();
  const provider = useAiSettingsStore((s) => s.settings?.config.provider ?? "off");
  const local = useAiSettingsStore((s) => s.settings !== null && s.settings.config.provider !== "off" && reachOf(s.settings.config) === "local");
  useEffect(() => void useAiConsentStore.getState().load(), []);
  if (provider === "off") {
    return null;
  }
  return (
    <details className="px-1 pt-1.5 text-note leading-snug text-[var(--cf-text-muted)]">
      <summary className="cursor-pointer select-none">
        {local ? t("ai.engine.staysHere") : `${t("db.ai.sends")} · ${t("db.ai.to", { provider: t(PROVIDER_LABEL[provider]) })}`}
      </summary>
      <p className="py-1">{t("db.ai.sendsSchema", { scope: scope || t("db.ai.scopeAll") })}</p>
      <div className="flex flex-col gap-1">
        <label className="flex cursor-pointer items-start gap-1.5">
          <Checkbox checked={sendEditor} onChange={setSendEditor} />
          {t("db.ai.sendEditor")}
        </label>
        <label className="flex cursor-pointer items-start gap-1.5">
          <Checkbox checked={sendOutcome} onChange={setSendOutcome} />
          {t("db.ai.sendOutcome")}
        </label>
      </div>
    </details>
  );
}
