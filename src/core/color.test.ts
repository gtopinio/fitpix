import { describe, expect, it } from "vitest";
import { cssRgb, parseHexColor } from "./color";

describe("parseHexColor", () => {
  it("parses 3-digit and 6-digit hex colors", () => {
    expect(parseHexColor("#fff")).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseHexColor("#000000")).toEqual({ r: 0, g: 0, b: 0 });
    expect(parseHexColor(" #1a2B3c ")).toEqual({ r: 26, g: 43, b: 60 });
    expect(cssRgb({ r: 1, g: 2, b: 3 })).toBe("rgb(1, 2, 3)");
  });

  it("rejects invalid colors", () => {
    for (const value of ["", "white", "#12", "#12345", "#gggggg", "rgb(1,2,3)", "#1234567"]) {
      expect(parseHexColor(value)).toBeNull();
    }
  });
});
