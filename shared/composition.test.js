import { describe, expect, it } from "vitest";
import { encodeCode } from "./code-text.js";
import { TOUR_LIMITS, emptyScene, validateTour } from "./tour-schema.js";

const ID = "5b1f0d6e-0000-4000-8000-000000000001";
const composition = (extra = {}) => ({ source: encodeCode("export const Scene = () => null;"), js: encodeCode("exports.Scene = function () { return null; };"), facts: { name: "Glioma", value: 99.08 }, pictures: { "data/a.jpg": { asset: ID, aspect: 0.8 } }, model: "us.moonshotai.kimi-k3.1", ...extra });
const tourWith = (value, key = "s1") => ({ schema: 2, scenes: [{ ...emptyScene(key, "Scene"), composition: value }] });
const messages = (content) => validateTour(content).errors.map((error) => `${error.path}: ${error.message}`);

describe("a designed scene (composition)", () => {
  it("accepts a complete one, and a tour without any", () => {
    expect(messages(tourWith(composition()))).toEqual([]);
    expect(messages({ schema: 2, scenes: [emptyScene("s1", "Plain")] })).toEqual([]);
  });
  it("accepts one without pictures or a model name", () => {
    const { pictures: _p, model: _m, ...bare } = composition();
    expect(messages(tourWith(bare))).toEqual([]);
  });
  it("needs an object", () => {
    expect(messages(tourWith("code")).join()).toMatch(/must be an object/);
    expect(messages(tourWith(null)).join()).toMatch(/must be an object/);
  });
  it("refuses unknown keys", () => {
    expect(messages(tourWith(composition({ extra: 1 }))).join()).toMatch(/extra/);
  });
  it("limits the source, the compiled code and the facts", () => {
    expect(messages(tourWith(composition({ source: "" }))).join()).toMatch(/code must be base64 text of 1 to/);
    expect(messages(tourWith(composition({ source: "A".repeat(TOUR_LIMITS.compositionSourceLength + 4) }))).join()).toMatch(/code must be base64 text of 1 to/);
    expect(messages(tourWith(composition({ js: "A".repeat(TOUR_LIMITS.compositionJsLength + 4) }))).join()).toMatch(/compiled code must be base64 text/);
    expect(messages(tourWith(composition({ facts: { text: "x".repeat(TOUR_LIMITS.compositionFactsLength) } }))).join()).toMatch(/facts .* at most/);
    expect(messages(tourWith(composition({ facts: [1, 2] }))).join()).toMatch(/facts of a designed scene must be an object/);
  });
  it("refuses code that is not base64: the data API's firewall would refuse it, and it must never be run as it is", () => {
    for (const plain of ["export const Scene = () => null;", `import x from "../../../src/kit";`, "<div>hi</div>", "abc", "A B C D"]) {
      expect(messages(tourWith(composition({ source: plain }))).join()).toMatch(/source: .*base64/);
      expect(messages(tourWith(composition({ js: plain }))).join()).toMatch(/js: .*base64/);
    }
  });
  it("accepts code that is only a little under the limit", () => {
    const nearly = (limit) => encodeCode("x".repeat(Math.floor(((limit - 4) / 4) * 3)));
    expect(messages(tourWith(composition({ source: nearly(TOUR_LIMITS.compositionSourceLength), js: nearly(TOUR_LIMITS.compositionJsLength) })))).toEqual([]);
  });
  it("names a picture by an asset id and a sensible aspect ratio", () => {
    expect(messages(tourWith(composition({ pictures: { "a.jpg": { asset: "https://evil.example/x.png", aspect: 1 } } }))).join()).toMatch(/by its id/);
    expect(messages(tourWith(composition({ pictures: { "a.jpg": { asset: ID, aspect: 0 } } }))).join()).toMatch(/from 0\.1 to 10/);
    expect(messages(tourWith(composition({ pictures: { "a.jpg": { asset: ID, aspect: Number.NaN } } }))).join()).toMatch(/from 0\.1 to 10/);
    expect(messages(tourWith(composition({ pictures: { "a.jpg": { asset: ID, aspect: 1, url: "x" } } }))).join()).toMatch(/url/);
    expect(messages(tourWith(composition({ pictures: { "a.jpg": "x" } }))).join()).toMatch(/must be an object like/);
  });
  it("limits the number of pictures", () => {
    const pictures = Object.fromEntries(Array.from({ length: TOUR_LIMITS.maxCompositionPictures + 1 }, (_, i) => [`p${i}.jpg`, { asset: ID, aspect: 1 }]));
    expect(messages(tourWith(composition({ pictures }))).join()).toMatch(/at most 12 pictures/);
  });
  it("limits how many scenes of a tour are designed", () => {
    const scenes = Array.from({ length: TOUR_LIMITS.maxCompositions + 1 }, (_, i) => ({ ...emptyScene(`s${i + 1}`, `Scene ${i + 1}`), composition: composition() }));
    expect(messages({ schema: 2, scenes }).join()).toMatch(/at most 10 designed scenes/);
    expect(messages({ schema: 2, scenes: scenes.slice(0, TOUR_LIMITS.maxCompositions) })).toEqual([]);
  });
  it("stays within the database's size limit: the code of all designed scenes together is capped", () => {
    const biggest = composition({ source: "A".repeat(TOUR_LIMITS.compositionSourceLength), js: "A".repeat(TOUR_LIMITS.compositionJsLength), facts: { t: "x".repeat(TOUR_LIMITS.compositionFactsLength - 20) } });
    const scenes = Array.from({ length: TOUR_LIMITS.maxCompositions }, (_, i) => ({ ...emptyScene(`s${i + 1}`, `Scene ${i + 1}`), composition: biggest }));
    // Ten scenes of the largest size are refused for their code together; any tour that is accepted fits under the database's limit.
    expect(messages({ schema: 2, scenes }).join()).toMatch(/characters of code together/);
    const accepted = Array.from({ length: TOUR_LIMITS.maxCompositions }, (_, i) => ({ ...emptyScene(`s${i + 1}`, `Scene ${i + 1}`), composition: composition({ source: "A".repeat(14000), js: "A".repeat(19000), facts: { t: "x".repeat(TOUR_LIMITS.compositionFactsLength - 20) } }) }));
    expect(messages({ schema: 2, scenes: accepted })).toEqual([]);
    expect(JSON.stringify({ schema: 2, scenes: accepted }).length).toBeLessThan(450 * 1024);
  });
  it("keeps the ordinary layers next to the designed scene, as its fallback", () => {
    const content = tourWith(composition());
    content.scenes[0].layers = [{ key: "l1", kind: "text", x: 1000, y: 1000, w: 5000, text: "Fallback", size: "large", style: "plain" }];
    expect(messages(content)).toEqual([]);
  });
});
