import {
  isPersonal,
  defaultModel,
  makeAgent,
  connect,
  type Factory,
  type Channel,
} from "./factory";

import { editorModel } from "./models";
import { recordingStep } from "./recording";

export function content(): Factory {
  const channels = ["research", "ideas", "approved", "scripts", "videos"].map(
    (id, i): Channel => ({
      type: "channel",
      path: "factory/content/" + id,
      id,
      x: 118 + i * 268,
      y: 416,
    }),
  );
  const idea = makeAgent(
    "idea-agent",
    "idea-agent",
    "eve",
    252,
    186,
    "gpt-5 via Gateway",
    ["Zernio", "monid"],
  );

  let f: Factory = {
    id: "content",
    name: "Content factory",
    revision: 0,
    nodes: [
      ...channels,
      {
        id: "inbox",
        type: "channel",
        path: "factory/content/people/agustin",
        x: 706,
        y: 657,
      },
      idea,
      {
        ...makeAgent("agustin", "Agustin", "person", 520, 186),
        initials: "AS",
      },
      makeAgent("script-droid", "script-droid", "droid", 788, 186, "Droid"),
      {
        ...makeAgent("edit-droid", "edit-droid", "droid", 1056, 186),
        sandbox: {
          kind: "vercel",
          repo: "zelto/video-creation",
          status: "ready",
        },
      },
      {
        ...makeAgent(
          "watcher",
          "no-data watcher",
          "builtin",
          358,
          657,
          "Small model",
        ),
        below: true,
        instructions: "Ping me when an idea has no data behind it.",
      },
      {
        ...makeAgent("grok-bot", "Cheif of staff", "grok", 1056, 657),
        picture: "/logos/grok-bot-chief-of-staff.svg",
        profile: "s4m3r/chief-of-staff",
        note: "Tells you what needs your attention.",
        below: true,
      },
      {
        id: "plan",
        type: "note",
        text: "Content factory v1\nDaily 7am · goal 1 video/day",
        x: 132,
        y: 31,
      },
      { id: "me", type: "text", text: "it’s me lol", x: 663, y: 43 },
      {
        id: "arrow",
        type: "doodle",
        x: 569,
        y: 69,
        points: [
          [36, -22],
          [30, -21],
          [19, -18],
          [4, -14],
          [-9, -9],
          [-21, -3],
          [-33, 6],
          [-36, 11],
          [-32, 0],
          [-27, -7],
          [-33, 4],
          [-36, 12],
          [-29, 11],
          [-18, 8],
        ],
      },
    ],
    edges: [],
  };
  for (const agent of f.nodes) {
    if (
      agent.type !== "agent" ||
      isPersonal(agent.kind) ||
      agent.kind === "person"
    )
      continue;
    agent.model = defaultModel(agent.kind);

    switch (agent.id) {
      case "idea-agent":
        agent.operation = "ideas";
        agent.instructions =
          "Propose two short video concepts. Use one owned post and a matching reference for each. Cite the source data for each idea. Give a strong hook and explain why the numbers support it.";
        break;
      case "script-droid":
        agent.operation = "script";
        agent.instructions =
          "Write a 30-second voiceover. Start with the approved hook, give one specific example and finish with an actionable takeaway.";
        break;
      case "edit-droid":
        agent.operation = "edit";
        agent.model = editorModel;
        agent.instructions =
          "Use the signal theme, vertical 9:16 framing and captions.";
        break;
      case "watcher":
        agent.operation = "monitor";
        break;
    }
  }
  const line = [
    "research",
    "idea-agent",
    "ideas",
    "agustin",
    "approved",
    "script-droid",
    "scripts",
    "edit-droid",
    "videos",
  ];
  for (const chain of [line, ["ideas", "watcher", "inbox", "grok-bot"]]) {
    chain.slice(1).forEach((to, i) => {
      f = connect(f, chain[i], to, "edge-" + to);
    });
  }
  return recordingStep(f);
}
