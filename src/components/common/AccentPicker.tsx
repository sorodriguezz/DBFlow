import { Check, Pipette } from "lucide-react";
import { ACCENTS, accentColors, parseAccent } from "../../lib/accent";
import { GROUND } from "../../lib/codeThemes";
import { useT } from "../../state/languageStore";
import { useThemeStore } from "../../state/themeStore";

/** The accents on offer, and any other colour. Applied on the press, to the whole app. */
export function AccentPicker() {
  const t = useT();
  const { accent, resolved, setAccent } = useThemeStore();
  const own = !ACCENTS.some((entry) => entry.id === accent);
  const ring = (current: boolean) => (current ? "shadow-[0_0_0_2px_var(--cf-surface),0_0_0_3.5px_var(--cf-text)]" : "hover:shadow-[0_0_0_2px_var(--cf-surface),0_0_0_3.5px_var(--cf-border-strong)]");
  return (
    <div role="radiogroup" aria-label={t("settings.accent")} className="flex flex-wrap items-center gap-2.5">
      {ACCENTS.map(({ id, name }) => {
        const { fill, onFill } = accentColors(id, GROUND[resolved]);
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={accent === id}
            aria-label={t(`settings.accent.${name}`)}
            title={t(`settings.accent.${name}`)}
            onClick={() => setAccent(id)}
            style={{ background: fill, color: onFill }}
            className={`flex h-6 w-6 items-center justify-center rounded-full ${ring(accent === id)}`}
          >
            {accent === id && <Check size={13} strokeWidth={3} aria-hidden />}
          </button>
        );
      })}
      <label
        title={t("settings.accent.own")}
        style={own ? { background: accent } : undefined}
        className={`relative flex h-6 w-6 items-center justify-center rounded-full ${own ? "" : "border border-[var(--cf-border-strong)]"} ${ring(own)}`}
      >
        {!own && <Pipette size={12} aria-hidden />}
        <input
          type="color"
          aria-label={t("settings.accent.own")}
          value={own ? accent : "#2f6bff"}
          onChange={(e) => setAccent(parseAccent(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}
