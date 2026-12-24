import { describe, expect, it } from "vitest";
import { ACCENTS, accentColors, contrast, parseAccent, type Accent } from "./accent";
import { GROUND } from "./codeThemes";

const MUTED = { light: "#5c5c5c", dark: "#a3a3a3" };

describe("accent", () => {
  const picked: Accent[] = [...ACCENTS.map((accent) => accent.id), "#ffffff", "#000000", "#ffff00", "#808080", "#00ff00", "#1a1a80"];

  it.each(["light", "dark"] as const)("reads on the %s ground whatever colour is picked", (mode) => {
    const { surface } = GROUND[mode];
    for (const accent of picked) {
      const { text, fill, onFill, soft, tab } = accentColors(accent, GROUND[mode]);
      expect(contrast(text, surface), `${accent} text`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(text, soft), `${accent} text on its tint`).toBeGreaterThanOrEqual(4.5);
      // What is selected is told from what is not, and is still read.
      for (const tint of [soft, tab]) {
        expect(contrast(tint, surface), `${accent} tint`).toBeGreaterThanOrEqual(mode === "dark" ? 1.6 : 1.18);
        expect(contrast(MUTED[mode], tint), `${accent} muted text`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(onFill, fill), `${accent} label`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(fill, surface), `${accent} edge`).toBeGreaterThanOrEqual(1.55);
    }
  });

  it("falls back to neutral when what was stored isn't a colour", () => {
    expect(parseAccent(undefined)).toBe("neutral");
    expect(parseAccent("url(x)")).toBe("neutral");
    expect(parseAccent("#2F6BFF")).toBe("#2f6bff");
  });
});
