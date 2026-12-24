import { describe, expect, it } from "vitest";
import { nextColumn } from "./newRow";

describe("nextColumn", () => {
  const auto = (column: number) => column === 0;
  it("starts on the first one that has to be written", () => {
    expect(nextColumn([0, 1, 2], null, 1, auto)).toBe(1);
    expect(nextColumn([0], null, 1, auto)).toBeNull();
  });
  it("follows the order on screen, both ways, and stops at the ends", () => {
    expect(nextColumn([2, 0, 1], 2, 1, auto)).toBe(1);
    expect(nextColumn([2, 0, 1], 1, -1, auto)).toBe(2);
    expect(nextColumn([2, 0, 1], 1, 1, auto)).toBeNull();
    expect(nextColumn([2, 0, 1], 2, -1, auto)).toBeNull();
  });
});
