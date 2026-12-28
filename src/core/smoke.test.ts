import { describe, expect, it } from "vitest";

describe("node test runner", () => {
  it("runs in a node environment", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof process.versions.node).toBe("string");
  });
});
