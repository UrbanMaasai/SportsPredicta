import { describe, expect, it } from "vitest";
import { prepareScreenshot } from "./api";

describe("prepareScreenshot", () => {
  it("sends small files, and anything the browser can't scale, unchanged", async () => {
    const small = new File([new Uint8Array(1000)], "s.png", { type: "image/png" });
    const r = await prepareScreenshot(small);
    expect(r.mimeType).toBe("image/png");
    expect(r.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    // jsdom has no createImageBitmap: a big file falls back to the original rather than failing the import.
    const big = new File([new Uint8Array(2_000_000)], "b.png", { type: "image/png" });
    expect((await prepareScreenshot(big)).mimeType).toBe("image/png");
  });
});
