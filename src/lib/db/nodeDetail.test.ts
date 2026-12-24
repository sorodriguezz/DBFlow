import { expect, it } from "vitest";
import { nodeDetail } from "./nodeDetail";

it("words the row estimate and leaves the comment alone", () => {
  expect(nodeDetail("~2 rows")).toBe("~2 rows");
  expect(nodeDetail("~1 rows · People")).toBe("~1 row · People");
  expect(nodeDetail("~0 rows")).toBe("~0 rows");
  expect(nodeDetail("1 keys")).toBe("1 key");
  expect(nodeDetail("≥40 keys")).toBe("≥40 keys");
  expect(nodeDetail("Keeps ~3 rows")).toBe("Keeps ~3 rows");
});
