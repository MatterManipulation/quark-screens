import { describe, expect, test } from "vitest";
import { assetRefusal, sniff, withAssetIds } from "../src/assets.js";

const encode = (text: string) => new TextEncoder().encode(text);

function png(w: number, h: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, w);
  view.setUint32(20, h);
  return bytes;
}

describe("pictures", () => {
  test("a PNG is accepted with its size", () => {
    expect(sniff(png(390, 844))).toMatchObject({ type: "image/png", w: 390, h: 844 });
  });

  test("a safe static SVG is accepted and sanitized; sneaky SVG is refused", () => {
    const plain =
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24"/></svg>';
    expect(sniff(encode(plain))).toMatchObject({ type: "image/svg+xml", w: 24, h: 24 });
    const sneaky =
      '<svg xmlns="http://www.w3.org/2000/svg"><style>@import "https://example.com/x.css";</style><animate attributeName="href"/></svg>';
    expect(sniff(encode(sneaky))).toBeUndefined();
  });

  test("the refusal names the formats to use", () => {
    expect(assetRefusal).toBe("Use PNG, JPEG, WebP, GIF, safe SVG or a WOFF2 font.");
  });
});

describe("a picture named in its own batch", () => {
  test("the asset op's id stands for the stored picture in the batch's src, ref and refs", () => {
    const ops = [
      { op: "asset", id: "p-0123", name: "logo.png" },
      { op: "screen", id: "home", ref: "logo", refs: { "default/dark": "logo", old: null } },
      { op: "layer", screen: "home", node: { id: "pic", type: "image", src: "logo" } },
      { op: "set", screen: "home", layers: ["title"], fields: { text: "logo" } },
    ];
    expect(withAssetIds(ops, new Map([["logo", "p-0123"]]))).toEqual([
      { op: "asset", id: "p-0123", name: "logo.png" },
      { op: "screen", id: "home", ref: "p-0123", refs: { "default/dark": "p-0123", old: null } },
      { op: "layer", screen: "home", node: { id: "pic", type: "image", src: "p-0123" } },
      { op: "set", screen: "home", layers: ["title"], fields: { text: "logo" } },
    ]);
  });
});
