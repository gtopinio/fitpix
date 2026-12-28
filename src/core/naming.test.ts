import { describe, expect, it } from "vitest";
import { assignOutputNames, extensionForFormat, type OutputNameInput } from "./naming";

function converted(originalName: string, outputFormat: OutputNameInput["outputFormat"] = "jpeg"): OutputNameInput {
  return { originalName, keptOriginal: false, outputFormat };
}

function kept(originalName: string): OutputNameInput {
  return { originalName, keptOriginal: true, outputFormat: "jpeg" };
}

describe("assignOutputNames", () => {
  it("names compressed results {stem}_compressed.{ext} using the output format", () => {
    expect(assignOutputNames([converted("logo.png", "webp")])).toEqual(["logo_compressed.webp"]);
    expect(assignOutputNames([converted("photo.jpeg", "jpeg")])).toEqual(["photo_compressed.jpg"]);
    expect(assignOutputNames([converted("shot.heic", "png")])).toEqual(["shot_compressed.png"]);
    expect(extensionForFormat("jpeg")).toBe("jpg");
    expect(extensionForFormat("webp")).toBe("webp");
    expect(extensionForFormat("png")).toBe("png");
  });

  it("keeps the original name for kept originals", () => {
    expect(assignOutputNames([kept("holiday.JPG")])).toEqual(["holiday.JPG"]);
    expect(assignOutputNames([kept("scan.png")])).toEqual(["scan.png"]);
  });

  it("adds -2, -3 suffixes for case-insensitive collisions", () => {
    const names = assignOutputNames([
      converted("a.jpg", "jpeg"),
      converted("A.jpg", "jpeg"),
      converted("a.JPG", "jpeg"),
    ]);
    expect(names).toEqual([
      "a_compressed.jpg",
      "A_compressed-2.jpg",
      "a_compressed-3.jpg",
    ]);
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(3);
  });

  it("resolves collisions between kept originals case-insensitively", () => {
    expect(assignOutputNames([kept("a.jpg"), kept("A.jpg"), kept("a.JPG")])).toEqual([
      "a.jpg",
      "A-2.jpg",
      "a-3.JPG",
    ]);
  });

  it("resolves collisions between compressed and kept names in queue order", () => {
    const names = assignOutputNames([
      kept("pic_compressed.jpg"),
      converted("pic.jpg", "jpeg"),
      converted("pic_compressed.jpg", "jpeg"),
    ]);
    expect(names).toEqual([
      "pic_compressed.jpg",
      "pic_compressed-2.jpg",
      "pic_compressed_compressed.jpg",
    ]);
  });

  it("strips path segments and reserved characters", () => {
    expect(assignOutputNames([converted("my/dir/we?ird:na*me.jpg")])).toEqual([
      "weirdname_compressed.jpg",
    ]);
    expect(assignOutputNames([converted("C:\\Users\\me\\Pictures\\holiday.jpg")])).toEqual([
      "holiday_compressed.jpg",
    ]);
    expect(assignOutputNames([converted('bad<>:"|?*\u0007name.png', "webp")])).toEqual([
      "badname_compressed.webp",
    ]);
    expect(assignOutputNames([converted("report . . .jpg")])).toEqual(["report_compressed.jpg"]);
  });

  it("falls back to a safe stem when nothing usable remains", () => {
    expect(assignOutputNames([converted("???.png", "webp")])).toEqual(["image_compressed.webp"]);
    expect(assignOutputNames([kept("...")])).toEqual(["image"]);
  });

  it("caps the stem at 100 characters", () => {
    const longStem = "a".repeat(150);
    const [name] = assignOutputNames([converted(`${longStem}.jpg`, "jpeg")]);
    expect(name).toBe(`${"a".repeat(100)}_compressed.jpg`);
    expect(name).toBeDefined();

    const emojiStem = "\u{1f600}".repeat(120);
    const [emojiName] = assignOutputNames([converted(`${emojiStem}.png`, "webp")]);
    expect(emojiName).toBeDefined();
    if (emojiName) {
      expect(Array.from(emojiName.replace("_compressed.webp", ""))).toHaveLength(100);
    }
  });

  it("handles names without an extension", () => {
    expect(assignOutputNames([converted("photo")])).toEqual(["photo_compressed.jpg"]);
    expect(assignOutputNames([kept("photo")])).toEqual(["photo"]);
  });

  it("computes names consistently for the whole queue in order", () => {
    const items = [converted("a.jpg"), converted("A.jpg"), kept("b.jpg")];
    expect(assignOutputNames(items)).toEqual([
      "a_compressed.jpg",
      "A_compressed-2.jpg",
      "b.jpg",
    ]);
  });
});
