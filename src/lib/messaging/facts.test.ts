import { describe, expect, it } from "vitest";
import { factValue, publishedDetail } from "./facts";

describe("publishedDetail", () => {
  it("says where a message went without the backend's words", () => {
    expect(publishedDetail("orders.new · stored in ORDERS · seq 7")).toBe("orders.new → ORDERS · #7");
    expect(publishedDetail("orders · routed")).toBe("orders");
    expect(publishedDetail("orders/0 · offset 3")).toBe("orders/0 · offset 3");
  });
});

describe("factValue", () => {
  it("shows the storage as a size and leaves the rest alone", () => {
    expect(factValue("storage", "2048")).toBe("2.0 KB");
    expect(factValue("streams", "2048")).toBe("2048");
  });
});
