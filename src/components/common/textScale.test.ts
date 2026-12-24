import { describe, expect, it } from "vitest";

const sources = import.meta.glob<string>(["../../**/*.{ts,tsx}", "!../../**/*.test.ts"], { query: "?raw", import: "default", eager: true });

describe("text sizes", () => {
  it("come from the scale in index.css, never from the call site", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(100);
    const loose = Object.entries(sources).flatMap(([file, code]) =>
      (code.match(/\btext-(?:\[[\d.]+(?:px|r?em)\]|(?:xs|sm|base|lg|\d?xl)\b)/g) ?? []).map((size) => `${file}: ${size}`),
    );
    expect(loose).toEqual([]);
  });
});
