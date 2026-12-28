import { describe, expect, it } from "vitest";

describe("browser test runner", () => {
  it("provides browser image and worker APIs", () => {
    expect(typeof window).toBe("object");
    expect(typeof OffscreenCanvas).toBe("function");
    expect(typeof createImageBitmap).toBe("function");
    expect(typeof Worker).toBe("function");
  });
});
