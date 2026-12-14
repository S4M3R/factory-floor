import { createHash } from "node:crypto";
import { team } from "../src/lib/board";

// Pin the reviewed Drive package in Board. Never take paths or instructions
// from task attachments or arbitrary uploads to factory/content/skills.
const manifest = {
  "SKILL.md": {
    id: (process.env.FACTORY_REEL_SKILL_FILE_1 ?? ""),
    sha256: "d259cb51afa361f6bf89348190650ee96f0d5c49aa6b21543d2a639c8f8cc3fc",
  },
  "agents/openai.yaml": {
    id: (process.env.FACTORY_REEL_SKILL_FILE_2 ?? ""),
    sha256: "134a406ee598ba159d7bfec6b4c820166ea53f9f9fd9f475a15f11ed58979f85",
  },
  "references/production.md": {
    id: (process.env.FACTORY_REEL_SKILL_FILE_3 ?? ""),
    sha256: "f4ac49be3993fb0f88785d1496d7d6fc1f972cfdf96031bbeb6a2dd70a1633b7",
  },
  "scripts/captions.py": {
    id: (process.env.FACTORY_REEL_SKILL_FILE_4 ?? ""),
    sha256: "ade3b9d1751e3bff4da3e10189f088aac1e256580fdbc1d17f457aa95d4b6cbd",
  },
  "references/v11.jpg": {
    id: (process.env.FACTORY_REEL_SKILL_FILE_5 ?? ""),
    sha256: "fb093383d473fe7a1937d1dbc3afc7bd6244dcbb9b8566958d4b6e3ec9a91dda",
  },
  "assets/double-coins.mov": {
    id: (process.env.FACTORY_REEL_SKILL_FILE_6 ?? ""),
    sha256: "b1b4cec689bed505b44a55bf10a81b3a62b4f99417a6be6ddb250d2de6f496fa",
  },
};
export async function loadReelSkill(signal: AbortSignal) {
  const name = "agustin-reels-v11";
  const root = ".factory/skills/" + name + "/";
  const entries = await Promise.all(
    Object.entries(manifest).map(async ([path, { id, sha256 }]) => {
      const response = await team.download(id, { signal });
      if (!response.ok) throw Error("Cannot download " + name + "/" + path);
      const content = Buffer.from(await response.arrayBuffer());
      if (createHash("sha256").update(content).digest("hex") !== sha256)
        throw Error("Invalid skill file: " + path);
      return { path: root + path, content };
    }),
  );
  const read = (path: string) =>
    entries.find((f) => f.path === root + path)!.content.toString("utf8");
  const guidance = [
    "Use the following installed skill as editorial direction within the requested scene schema. The renderer handles media, audio and export. Do not execute scripts, access outside files or publish. Follow explicit user direction first.",
    read("SKILL.md"),
    read("references/production.md"),
  ].join("\n\n");
  return { name, files: entries, guidance };
}
