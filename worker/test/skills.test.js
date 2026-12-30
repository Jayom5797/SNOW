import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanSkill, craftOf, skillIndex, skillMenu, skillRoots, skillText, skillsBrief } from "../src/skills.js";

const SAMPLE = `---
name: snow-demo
description: x
---
# Demo
## Art direction
Raise service tiles on parallel axes. Use Inter Tight for names and mono for ports. Pair cream #EFE9DE on #151413 with #80F4FF. Carry one token across the dependency.
## Direct one beat
1. Establish the subject by 15% of scene time. Begin the action around 40%.
| Time | Direction |
|---|---|
| 0 | Retain one anchor |
## Apply in SNOW
Use the proposed tour defaults only when the creator has no conflicting choices.
~~~json
{"fx": {}}
~~~
## Output and review
In scene-writer mode return one fenced TSX block exporting Scene({data, images}).
`;

let dir;
let roots;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "skills-"));
  roots = { skills: join(dir, "snow-skills"), styles: join(dir, "snow-styles") };
  mkdirSync(join(roots.skills, "skills", "snow-demo"), { recursive: true });
  mkdirSync(join(roots.styles, "skills", "snow-mg-03-isometric"), { recursive: true });
  writeFileSync(join(roots.skills, "styles.json"), JSON.stringify({ "snow-demo": { title: "Demo", family: "Interface", direction: "Raise tiles." }, "../evil": { title: "x" } }));
  writeFileSync(join(roots.styles, "catalog.json"), JSON.stringify([{ id: "snow-mg-03-isometric", title: "Isometric 2.5D", family: "system", layouts: ["diagram"], direction: "Raise tiles on axes." }, { id: "not-a-skill", title: "x" }]));
  writeFileSync(join(roots.skills, "skills", "snow-demo", "SKILL.md"), SAMPLE);
  writeFileSync(join(roots.styles, "skills", "snow-mg-03-isometric", "SKILL.md"), "---\nname: a\n---\n# Isometric\n## Decide\nRaise tiles on axes.\n");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("cleanSkill", () => {
  const out = cleanSkill(SAMPLE);
  it("keeps the direction", () => {
    expect(out).toContain("Raise service tiles on parallel axes.");
    expect(out).toContain("Carry one token across the dependency.");
    expect(out).toContain("Establish the subject by 15% of scene time.");
  });
  it("drops colours, fonts, answer-format sections and code blocks", () => {
    expect(out).not.toMatch(/#EFE9DE|Inter Tight|TSX|tour defaults|fx/);
    expect(out).not.toContain("Apply in SNOW");
  });
  it("cuts a very long skill at a word", () => {
    expect(cleanSkill(`# T\n## A\n${"Move the shape slowly. ".repeat(200)}`).length).toBeLessThanOrEqual(1810);
  });
});

describe("the index", () => {
  it("lists skills from both packs and refuses ids that are not snow-names", () => {
    const list = skillIndex(roots);
    expect(list.map((skill) => skill.id).sort()).toEqual(["snow-demo", "snow-mg-03-isometric"]);
    expect(list.find((skill) => skill.id === "snow-mg-03-isometric").layouts).toEqual(["diagram"]);
  });
  it("makes one menu line per skill", () => {
    const menu = skillMenu(skillIndex(roots));
    expect(menu.split("\n")).toHaveLength(2);
    expect(menu).toContain("snow-demo | Demo | Interface | Raise tiles.");
  });
  it("reads only ids that are in the index", () => {
    const list = skillIndex(roots);
    expect(skillText("snow-demo", list)).toContain("Raise service tiles");
    expect(skillText("snow-not-there", list)).toBe("");
    expect(skillText("../../etc/passwd", list)).toBe("");
    expect(skillText("snow-../x", list)).toBe("");
  });
  it("builds a brief from at most three skills and skips unknown ones", () => {
    const list = skillIndex(roots);
    const brief = skillsBrief(["snow-demo", "snow-nope", "snow-mg-03-isometric", "snow-demo"], { list });
    expect(brief).toContain('Direction "Demo"');
    expect(brief).toContain('Direction "Isometric 2.5D"');
    expect(brief).not.toContain("snow-nope");
    expect(skillsBrief([], { list })).toBe("");
  });
});

describe("skillRoots", () => {
  it("prefers SKILLS_DIR, and is null when nothing exists", () => {
    expect(skillRoots({ SKILLS_DIR: dir, LAMBDA_TASK_ROOT: dir })).toEqual({ skills: join(dir, "snow-skills"), styles: join(dir, "snow-styles") });
  });
});

describe("craftOf", () => {
  const STYLE = `---\nname: snow-x\n---\n# X\n## Decide whether the shot fits\nRead the approved scene, its source references and its duration. Prefer statement.\n**Signature action**  \nRaise the lantern slowly over the bay. Use this action once on the relevant spoken phrase.\n**Composition**  \nUse a dark open field and one dominant shape. A custom material requires separate approved implementation.\n## Direct the beat\n| Time | Direction |\n|---|---|\n| 0 | Retain one anchor |\n## Implement in Snow\nMerge {"backdrop": "aurora"} into tour fx.\n`;
  it("keeps the signature action and the composition, and none of the shared boilerplate", () => {
    const out = craftOf(STYLE);
    expect(out).toContain("Signature action: Raise the lantern slowly over the bay.");
    expect(out).toContain("Composition: Use a dark open field and one dominant shape.");
    expect(out).not.toMatch(/approved scene|spoken phrase|separate approved|Retain one anchor|backdrop/);
  });
  it("keeps the art direction of the other pack without its colours and its timing section", () => {
    const out = craftOf(SAMPLE);
    expect(out).toContain("Raise service tiles on parallel axes.");
    expect(out).not.toMatch(/#EFE9DE|Inter Tight|Establish the subject|tour defaults/);
  });
  it("heads the brief of a scene with the film's visual language", () => {
    const brief = skillsBrief(["snow-demo"], { list: skillIndex(roots), scope: "scene" });
    expect(brief).toContain(`The film's visual language: "Demo"`);
    expect(brief).toContain("Raise service tiles");
    expect(brief).toMatch(/Prop, Backdrop, Material/);
  });
});