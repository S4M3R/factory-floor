import { scheduledPath } from "../src/lib/schedule";
import { savedRender } from "./footage";
import { footage } from "../src/lib/recording";
import { approvedInput, runInSandbox } from "./sandbox";
import type { SandboxRun } from "../src/lib/live";
import { askEve as ask } from "../src/lib/eve";
import type { MessageView } from "@vercel/board";
import { z } from "zod";
import type { Agent } from "../src/lib/factory";
import { callTool, discover } from "../src/lib/mcp";

function json(s: string) {
  return JSON.parse(s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1));
}
// Existing pre-structured runs may already have posted a refusal to the script queue.
export function requireArtifact(text: string) {
  const first = text
    .trim()
    .split("\n", 1)[0]
    .replace(/^[#* _]+/, "");
  if (
    /^(?:status\s*:\s*)?(?:no research (?:done|performed)|no handoff sent|(?:the )?item is not (?:marked as )?approved|awaiting approval|blocked(?:$|:)|I (?:can't|cannot|am unable to) (?:complete|perform|research|provide|proceed|write|access)\b)/i.test(
      first,
    )
  )
    throw Error("Missing deliverable: " + first.slice(0, 240));
}

// The first line becomes the recording ticket title. Keep the approved brief
// and hook intact when passing supporting work to the script writer.
export function droidHandoff(
  a: Agent,
  source: { text: string; channel: string },
  text: string,
) {
  if (a.operation === "script") {
    requireArtifact(text);
    const title = source.text.split("\n")[0].replace(/^#+\s*(Script · )?/, "");
    return "# Script · " + title + "\n\n" + text;
  }
  if (source.channel !== approvedInput) return text;
  requireArtifact(text);
  const [title, ...body] = source.text.trim().split("\n");
  const handoff = [
    title,
    "## Approved brief",
    body.join("\n").trim(),
    "## Supporting material",
    text,
  ]
    .filter(Boolean)
    .join("\n\n");
  if (handoff.length > 9800)
    throw Error(
      "Droid handoff exceeds the Board message limit. Shorten the brief or the research.",
    );
  return handoff;
}

export function droidOutputs(
  a: Agent,
  source: { text: string; channel: string },
  text: string,
) {
  if (
    source.channel === scheduledPath &&
    /^(?:```(?:json)?\s*)?\[\s*\](?:\s*```)?$/i.test(text.trim())
  )
    return [];
  return [droidHandoff(a, source, text)];
}

export async function work(
  a: Agent,
  m: MessageView,
  signal: AbortSignal,
  publish: (run: SandboxRun) => void = () => {},
) {
  const input = m.text;
  if (a.operation === "script") requireArtifact(input);
  const prompt = a.instructions + "\n<source>" + input + "</source>";
  let outputs: string[];
  if (a.kind === "droid") {
    const title = input.split("\n")[0].replace(/^#+\s*(Script · )?/, "");
    const file = m.labels["factory.render"];
    if (a.operation === "edit" && m.channel === footage && file) {
      publish({
        title,
        step: "Delivering saved video",
        logs: ["Reusing the attached MP4 without a new Droid session"],
      });
      const video = await savedRender(m.id, file, signal);
      return {
        outputs: [
          "# Video · " +
            title +
            "\n\nDelivered from the saved Factory Droid render.",
        ],
        video,
        credits: 0,
      };
    }
    const { text, video, credits } = await runInSandbox(a, m, signal, publish);
    if (video)
      return {
        outputs: [
          "# Video · " +
            title +
            "\n\nEdited in Factory Droid · Vercel Sandbox · H.264",
        ],
        video,
        credits,
      };
    if (!text) throw Error("Droid returned no script");
    return {
      outputs: droidOutputs(a, m, text),
      credits,
    };
  }
  switch (a.operation) {
    case "ideas": {
      const schema = z.object({
        ideas: z
          .array(
            z.object({
              title: z.string(),
              hook: z.string(),
              why: z.string(),
              owned: z.string().optional(),
              reference: z.string().optional(),
            }),
          )
          .min(1)
          .max(5),
      });
      const request =
        prompt +
        '\nRespond in valid JSON only: {"ideas":[{"title":"short title","hook":"spoken hook","why":"one sentence on why both posts support this concept","owned":"Z-1","reference":"M-1"}]}. Include only source IDs actually used. Omit unavailable IDs.';
      const ideas = schema.parse(json(await ask(a, request, signal))).ideas;
      outputs = ideas.map((idea) => {
        const evidence = [idea.owned, idea.reference].map((id) =>
          input.split("\n").find((l) => id && l.startsWith("- " + id + " ·")),
        );
        return `# ${idea.title}\n\n**Hook** — ${idea.hook}\n\n**Why** — ${idea.why}\n\n**Snapshot** ${m.id}\n\n${evidence.filter(Boolean).join("\n")}`;
      });
      break;
    }
    case "script":
      outputs = [
        await ask(
          a,
          prompt +
            "\nReturn Markdown with ## Script and ## Shot list. Include a short shot list with timings, framing and action. Keep the whole response under 6000 characters.",
          signal,
        ),
      ];
      break;
    case "edit":
      throw Error("Choose Factory Droid to render video");
    case "monitor": {
      const result = await ask(
        a,
        prompt +
          "\nIf the condition is met, output a short alert. Otherwise output only SKIP.",
        signal,
      );
      outputs = /^SKIP/i.test(result) ? [] : [result];
      break;
    }
    default: {
      const context = [];
      for (const server of a.tools) {
        const { tools, status } = await discover(server);
        if (status !== "connected") throw Error(server.name + " · " + status);
        const choice = json(
          await ask(
            a,
            prompt +
              "\nChoose an appropriate tool from " +
              JSON.stringify(tools) +
              ' or skip. JSON only {"name":"tool name or skip","args":{}}',
            signal,
          ),
        );
        if (choice.name !== "skip")
          context.push(await callTool(server, choice.name, choice.args));
      }
      outputs = [
        await ask(
          a,
          prompt + "\nMCP evidence: " + JSON.stringify(context),
          signal,
        ),
      ];
    }
  }
  return { outputs };
}
