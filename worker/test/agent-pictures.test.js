// The helper can see the project: it lists the repository's pictures, looks at some of them, and may use one in a video plan.
// What is checked here: the two image tools only open real pictures of this import, the byte checks hold, a look is limited,
// the picture reaches the model as an image block next to its text, a plan may only use a picture that exists, and the
// loop still treats text-only tools as before.
import { describe, expect, it } from "vitest";
import { runAgent } from "../src/agent/run-agent.js";
import { createTourBuilderTools, imageFormatOf, LIMITS } from "../src/agent/tools.js";
import { createFakeData } from "./helpers/fake-data.js";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png body")]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("jpeg body")]);
const BIG = Buffer.concat([PNG, Buffer.alloc(Math.ceil(LIMITS.maxViewBytes))]);
const OBJECTS = { "assets/logo.png": PNG, "docs/shot.jpg": JPG, "assets/big.png": BIG, "assets/fake.png": Buffer.from("not a picture"), "README.md": Buffer.from("# Demo\nThis is a demo.\n") };
const OWNER = "user-1";
const REPO = "0a1b2c3d-0000-4000-8000-000000000002";
const row = (path, i) => ({ id: i + 1, snapshot_id: "snap-1", path, language: /\.(png|jpg)$/.test(path) ? "image" : "markdown", support_level: "file", line_count: 0, size_bytes: OBJECTS[path].length });
const storage = { get: async (key) => { const found = OBJECTS[key.replace("snapshots/snap-1/", "")]; if (!found) throw new Error("no such object"); return found; } };
const data = () =>
  createFakeData({
    repositories: [{ id: REPO, owner_id: OWNER, github_owner: "acme", github_name: "demo" }],
    snapshots: [{ id: "snap-1", repository_id: REPO, owner_id: OWNER, status: "ready", completed_at: "2026-01-01", file_count: 5 }],
    snapshot_files: Object.keys(OBJECTS).map(row),
    symbols: [],
    symbol_edges: [],
    jobs: [{ id: "job-1", owner_id: OWNER, status: "running" }],
  });
const make = async (mode = "storyboard") => {
  const proposals = [];
  const { tools } = await createTourBuilderTools({ client: data(), storage, snapshotId: "snap-1", onProposal: async (item) => proposals.push(item), mode });
  return { tool: (name) => tools.find((item) => item.name === name), names: tools.map((item) => item.name), proposals };
};

describe("imageFormatOf", () => {
  it("knows a picture by its first bytes, not by its name", () => {
    expect(imageFormatOf(PNG)).toBe("png");
    expect(imageFormatOf(JPG)).toBe("jpeg");
    expect(imageFormatOf(Buffer.from("GIF89a....."))).toBe("gif");
    expect(imageFormatOf(Buffer.concat([Buffer.from("RIFF"), Buffer.from([1, 2, 3, 4]), Buffer.from("WEBPVP8 ")]))).toBe("webp");
    expect(imageFormatOf(Buffer.from("<svg><script>alert(1)</script></svg>"))).toBeNull();
    expect(imageFormatOf(Buffer.from("not a picture"))).toBeNull();
  });
});

describe("list_images and view_image", () => {
  it("exist for a storyboard and not for a diagram run", async () => {
    expect((await make("storyboard")).names).toEqual(expect.arrayContaining(["list_images", "view_image", "propose_storyboard"]));
    expect((await make("diagram")).names).not.toContain("view_image");
  });
  it("lists only the pictures, with their size", async () => {
    const text = await (await make()).tool("list_images").run({});
    expect(text).toContain("assets/logo.png");
    expect(text).toContain("docs/shot.jpg");
    expect(text).not.toContain("README.md");
  });
  it("returns the picture as an image block with a line of text", async () => {
    const out = await (await make()).tool("view_image").run({ path: "assets/logo.png" });
    expect(out.text).toMatch(/assets\/logo\.png: a png picture/);
    expect(out.image.format).toBe("png");
    expect(Buffer.isBuffer(out.image.bytes)).toBe(true);
  });
  it("refuses a file that is not a picture of this import, a disguised file and a huge picture", async () => {
    const { tool } = await make();
    await expect(tool("view_image").run({ path: "README.md" })).rejects.toThrow(/not a picture in this repository/);
    await expect(tool("view_image").run({ path: "../../etc/passwd" })).rejects.toThrow(/not a picture in this repository/);
    await expect(tool("view_image").run({ path: "assets/fake.png" })).rejects.toThrow(/can look at/);
    await expect(tool("view_image").run({ path: "assets/big.png" })).rejects.toThrow(/too large to look at/);
  });
  it("stops after six looks", async () => {
    const { tool } = await make();
    for (let i = 0; i < LIMITS.maxImageViews; i += 1) await tool("view_image").run({ path: "assets/logo.png" });
    await expect(tool("view_image").run({ path: "docs/shot.jpg" })).rejects.toThrow(/already looked at 6/);
  });
});

describe("a plan that uses a picture", () => {
  const plan = (path) => ({
    title: "The logo, then the sea",
    scenes: [
      { layout: "title", seconds: 3, lines: ["Ghostlight Isles"] },
      { layout: "picture", seconds: 5, lines: ["The logo players see first"], picture: { path } },
      { layout: "end", seconds: 3, lines: ["Ghostlight Isles"] },
    ],
  });
  it("is saved when the picture exists", async () => {
    const { tool, proposals } = await make();
    await tool("propose_storyboard").run(plan("assets/logo.png"));
    expect(proposals).toHaveLength(1);
    expect(proposals[0].proposal.scenes[1]).toMatchObject({ layout: "picture", picture: { path: "assets/logo.png" } });
  });
  it("is sent back when the picture is not in the repository or is not a picture", async () => {
    const { tool, proposals } = await make();
    await expect(tool("propose_storyboard").run(plan("assets/invented.png"))).rejects.toThrow(/is not a picture in this repository/);
    await expect(tool("propose_storyboard").run(plan("README.md"))).rejects.toThrow(/is not a picture in this repository/);
    expect(proposals).toHaveLength(0);
  });
});

describe("the loop gives the model the picture", () => {
  it("puts an image block beside the tool's text in the next request", async () => {
    const requests = [];
    const script = [
      { output: { message: { role: "assistant", content: [{ toolUse: { toolUseId: "t1", name: "view_image", input: { path: "assets/logo.png" } } }] } }, stopReason: "tool_use", usage: { inputTokens: 100, outputTokens: 10 } },
      { output: { message: { role: "assistant", content: [{ text: "It is a logo." }] } }, stopReason: "end_turn", usage: { inputTokens: 100, outputTokens: 10 } },
    ];
    const bedrock = async (request) => {
      requests.push(JSON.parse(JSON.stringify(request, (_key, value) => (value?.type === "Buffer" ? "[bytes]" : value))));
      return script.shift();
    };
    const world = data();
    const job = { id: "job-1", owner_id: OWNER, type: "run_agent", input: { agent: "tour_builder", mode: "storyboard", repository_id: REPO, goal: "A demo" } };
    await runAgent({ client: world, storage, job, report: async () => {}, bedrock });
    const second = requests[1];
    const result = second.messages.at(-1).content[0].toolResult;
    expect(result.status).toBe("success");
    expect(result.content[0].text).toContain("a png picture");
    expect(result.content[1].image.format).toBe("png");
    expect(result.content[1].image.source).toBeTruthy();
  });
});
