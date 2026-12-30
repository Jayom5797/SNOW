import { createDataClient, must } from "../src/data.js";
import { decodeCode } from "../../shared/code-text.js";
process.env.AWS_REGION ??= "us-east-1";
const client = createDataClient("https://utsav-3vam--snow.backend.amplify.app");
const runs = must(await client.from("agent_runs").select("id,owner_id,repository_id").like("goal", "Make a short film that shows what this project%").order("created_at", { ascending: false }).limit(1), "runs");
const tours = must(await client.from("tours").select("id,title").eq("owner_id", runs[0].owner_id).order("created_at", { ascending: false }).limit(1), "tours");
const draft = must(await client.from("tour_drafts").select("content").eq("tour_id", tours[0].id).limit(1), "draft")[0];
for (const [i, scene] of draft.content.scenes.entries()) {
  const code = scene.composition ? decodeCode(scene.composition.source) : "";
  console.log(`${i + 1}. plan.picture=${JSON.stringify(scene.plan?.picture ?? null)} composition.pictures=${JSON.stringify(scene.composition?.pictures ?? null)} usesImages=${/images\s*\[/.test(code)} Frame=${/<Frame/.test(code)}`);
  if (scene.plan?.picture) console.log((code.match(/.*images.*/g) ?? []).slice(0, 4).join("\n"));
}