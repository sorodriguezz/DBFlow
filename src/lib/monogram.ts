import type { CSSProperties } from "react";

/** Two letters that stand for a workspace or an engine where there is no room for its name. */
export function monogram(name: string): string {
  const words = name.split(/[\s._\-/]+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  const word = words[0] ?? name;
  const hump = word.slice(1).search(/[A-Z0-9]/);
  if (hump >= 0) return (word[0] + word[hump + 1]).toUpperCase();
  return (word.slice(0, 2) || "?").toUpperCase();
}

/** One for each name, in order. Two that would read the same differ in the second letter while there is one to use. */
export function monograms(names: string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const first = monogram(name);
    const letters = [...name.toUpperCase().replace(/[\s._\-/]+/g, "")];
    const own = [first, ...letters.slice(1).map((letter) => letters[0] + letter)].find((one) => !taken.has(one)) ?? first;
    taken.add(own);
    return own;
  });
}

/**
 * The monogram's tile in its own colour — a wash behind, the colour pulled toward the
 * theme's text for the letters, and a ring. Mixed rather than used raw because the colour comes
 * from the database: a pale yellow at full strength behind white letters vanished on light, and
 * behind the colour's own ink it stays legible on both.
 */
export function monogramStyle(color: string): CSSProperties {
  return {
    background: `color-mix(in oklab, ${color} 18%, transparent)`,
    color: `color-mix(in oklab, ${color} 58%, var(--cf-text))`,
    boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${color} 38%, transparent)`,
  };
}
