import { rerenderClip } from "../../../../agents/footage";
import { matchesLabels, originalAccount } from "@/lib/review";
import { archived } from "@/lib/archive";
import { enabled as linearEnabled } from "@/lib/linear";
import { footage, recording, isRenderReply } from "@/lib/recording";
import { findClip } from "@/lib/clip";
import { nudge } from "@/lib/control";
import { z } from "zod";
import { latest, team, managedElsewhere } from "@/lib/board";
import {
  approve,
  channels,
  intake,
  reviewStation,
  scoped,
} from "@/lib/pipeline";
const schema = z.object({
  action: z.enum([
    "create",
    "reply",
    "approve",
    "cancel",
    "reopen",
    "deliver",
    "rerender",
  ]),
  path: z.string(),
  factory: z.enum(["content", "editing"]).optional(),
  requestId: z.uuid().optional(),
  version: z.number().int().optional(),
  id: z.string(),
  text: z.string().trim().max(9900).default(""),
});
export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return new Response(null, { status: 415 });
  try {
    const { action, path, id, text, factory, version, requestId } =
      schema.parse(await req.json());
    scoped(path);
    const explicitFactory =
      (action === "approve" || action === "rerender") && factory;
    const primary = await latest(team, explicitFactory || "content");
    const f = primary?.nodes.some(
      (n) => n.type === "channel" && n.path === path,
    )
      ? primary
      : explicitFactory
        ? undefined
        : await latest(team, "editing");
    if (!f?.nodes.some((n) => n.type === "channel" && n.path === path))
      throw Error("Save this queue first");
    if (["create", "reply", "cancel"].includes(action) && !text)
      throw Error("Text required");
    if (action === "create") {
      const task = await intake(team, f, path, text, id);
      await nudge().catch(() => {});
      return Response.json({ id: task });
    }
    const { message, replies } = await team.thread(id);
    if (message.channel !== path || message.id !== id)
      throw Error("Task outside selected queue");
    if (archived(message)) throw Error("Archived task. Refresh the editor.");
    const managedBy = managedElsewhere(message.task?.owner);
    const poolReview =
      action === "approve" &&
      managedBy === originalAccount &&
      (message.task?.state === "ready" ||
        (message.task?.state === "claimed" &&
          Date.parse(message.task.claim!.until) <= Date.now()));
    if (action !== "reply" && managedBy && !poolReview)
      throw Error("Manage this task in " + managedBy + ".");
    switch (action) {
      case "reply":
        await team.reply(id, {
          text,
          noSync: path !== recording || !linearEnabled,
        });
        break;
      case "approve":
        if (version !== undefined && version !== message.version)
          throw Error(
            "Task changed. Review the latest version before approving.",
          );
        await approve(team, f, message);
        break;
      case "cancel":
        await team.tasks.cancel(id, text.slice(0, 950));
        break;
      case "deliver": {
        if (path !== footage || message.task?.state !== "failed")
          throw Error("Only failed footage tasks can retry delivery");
        const file = replies
          .filter((r) => !r.deleted && isRenderReply(r))
          .flatMap((r) => r.attachments)
          .find(
            (a) =>
              a.id === text &&
              a.name === "factory-cut.mp4" &&
              a.type === "video/mp4",
          );
        if (!file) throw Error("Saved render unavailable");
        await team.label(id, { set: { "factory.render": file.id } });
        await team.tasks.reopen(id);
        break;
      }
      case "rerender": {
        if (
          path !== footage ||
          message.deleted ||
          message.task?.state !== "completed" ||
          message.task.owner !== (await team.me()).principal
        )
          throw Error("Choose completed footage owned by this editor.");
        if (!requestId || message.version !== version)
          throw Error("Footage changed. Refresh before rendering again.");
        if (reviewStation(f, path))
          throw Error(
            "This queue requires approval. Submit a new task for review.",
          );
        const clip = await rerenderClip(message, replies);
        const source = clip ? "board" : findClip([message.text])?.kind;
        if (
          !clip &&
          (message.labels["factory.clip"] === "board" ||
            (!source &&
              (message.labels.source || message.labels["factory.clip"])))
        )
          throw Error(
            "The original recording is missing. Upload it to a new task.",
          );
        const labels = {
          factory: f.id,
          ...(source ? { "factory.clip": source } : {}),
        };
        const editors = f.nodes.filter(
          (n) =>
            n.type === "agent" &&
            n.kind === "droid" &&
            n.operation === "edit" &&
            channels(f, n, true).some(
              (c) =>
                c.path === footage &&
                matchesLabels(c.filter, { ...labels, "factory.worker": n.id }),
            ),
        );
        if (editors.length !== 1)
          throw Error("Connect one video editing Droid to this queue.");
        const { task } = await team.tasks.create(footage, {
          id: "rerender-" + requestId,
          text: message.text,
          labels: {
            ...labels,
            "factory.worker": editors[0].id,
            ...(clip && {
              "factory.rerender": clip.source,
              "factory.recording": clip.id,
            }),
          },
          needs: [clip?.source ?? message.id],
          noSync: true,
        });
        await nudge().catch(() => {});
        return Response.json({ id: task.id });
      }
      case "reopen":
        await team.tasks.reopen(id);
        break;
    }
    if (action !== "reply") await nudge().catch(() => {});
    return Response.json({ id });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message.slice(0, 200) : "Action failed" },
      { status: 400 },
    );
  }
}
