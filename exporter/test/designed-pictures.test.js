import { describe, expect, it } from "vitest";
import { designedAssets, imageType, inlineDesignedPictures } from "../src/designed-pictures.mjs";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
const A = "5b1f0d6e-0000-4000-8000-0000000000aa";
const B = "5b1f0d6e-0000-4000-8000-0000000000bb";
const answer = (bytes, ok = true, status = 200) => ({ ok, status, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) });

describe("imageType", () => {
  it("knows the four kinds by their first bytes", () => {
    expect(imageType(PNG)).toBe("image/png");
    expect(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe("image/jpeg");
    expect(imageType(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(4)]))).toBe("image/webp");
    expect(imageType(Buffer.from("GIF89a....."))).toBe("image/gif");
  });
  it("refuses SVG, HTML, scripts and short files", () => {
    expect(imageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(imageType(Buffer.from("<html><script>alert(1)</script></html>"))).toBeNull();
    expect(imageType(Buffer.from([0x89, 0x50]))).toBeNull();
  });
});

describe("designedAssets", () => {
  it("lists each asset a designed scene names once, and ignores scenes without one", () => {
    const scenes = [{ composition: { pictures: { picture: { asset: A, aspect: 1 } } } }, { composition: { pictures: { picture: { asset: A, aspect: 1 }, other: { asset: B, aspect: 1 } } } }, { composition: null }, {}];
    expect(designedAssets(scenes).sort()).toEqual([A, B].sort());
  });
});

describe("inlineDesignedPictures", () => {
  it("returns a data address for each picture that is a real image", async () => {
    const out = await inlineDesignedPictures([A], { [A]: "https://signed.example/a" }, { fetchImpl: async () => answer(PNG) });
    expect(out[A]).toBe(`data:image/png;base64,${PNG.toString("base64")}`);
  });
  it("leaves out a picture with no address, a failed request, a thrown error, a non-image and a huge file", async () => {
    const messages = [];
    const huge = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    const fetches = { "https://s/none": null, "https://s/fail": answer(Buffer.alloc(1), false, 403), "https://s/html": answer(Buffer.from("<html></html>")), "https://s/huge": answer(huge) };
    const urls = { n: "https://s/none-x", f: "https://s/fail", h: "https://s/html", g: "https://s/huge", t: "https://s/throws" };
    const out = await inlineDesignedPictures(["missing", "n", "f", "h", "g", "t"], urls, {
      fetchImpl: async (url) => {
        if (url.endsWith("throws")) throw new Error("offline");
        return fetches[url] ?? answer(Buffer.alloc(1), false, 404);
      },
      log: (line) => messages.push(line),
    });
    expect(out).toEqual({});
    expect(messages.join(" ")).toMatch(/403/);
    expect(messages.join(" ")).toMatch(/not a small image/);
    expect(messages.join(" ")).toMatch(/offline/);
  });
  it("fetches only what it is asked for", async () => {
    const asked = [];
    await inlineDesignedPictures([A], { [A]: "https://signed.example/a", [B]: "https://signed.example/b" }, { fetchImpl: async (url) => (asked.push(url), answer(PNG)) });
    expect(asked).toEqual(["https://signed.example/a"]);
  });
});
