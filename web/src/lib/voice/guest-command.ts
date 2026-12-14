import { simpleCommand } from "../command";
import { newId, slug, type Factory } from "../factory";
import { scheduleCommand, watchPlan, type Plan } from "./changes";

// Guest input stays in the browser. Only explicit commands produce changes.
export function guestCommand(
  f: Factory,
  input: string,
  target?: string,
  timezone?: string,
): Plan | undefined {
  const text = input.trim().replace(/^please\s+/i, "");
  const daily = scheduleCommand(f, text, target, timezone);
  if (daily) return daily;
  const edit = (change: Plan["changes"][number]): Plan => ({
    reply: "",
    changes: [change],
  });
  if (
    /^(remove|delete) (this|it)( (one|agent|channel|note))?[.!]?$/i.test(
      text,
    ) &&
    target &&
    f.nodes.some((n) => n.id === target)
  )
    return edit({ op: "remove", id: target });

  const layout =
    /^(?:arrange|organize|order|layout|lay out|align)(?: (?:the |my )?(?:factory|everything|nodes|canvas))?(?: (?:in |as )?(?:a )?(grid|horizontal|vertical)(?:ly)?)?[.!]?$/i.exec(
      text,
    );
  if (layout) {
    const value = layout[1]?.toLowerCase();
    return edit({
      op: "layout",
      direction:
        value === "grid" || value === "vertical" ? value : "horizontal",
    });
  }
  const note = /^(?:add|create) (?:a )?note(?:[: ]+)\s*(.+)$/i.exec(text);
  if (note)
    return edit({ op: "note", id: newId(), text: note[1], position: null });
  const queue =
    /^(?:add|create) (?:a )?(?:channel|queue) (?:called )?#?([\w-]+)[.!]?$/i.exec(
      text,
    );
  if (queue && slug(queue[1]))
    return edit({
      op: "channel",
      id: newId(),
      path: "factory/" + f.id + "/" + slug(queue[1]),
      position: null,
    });
  if (/^(?:add|create|make)\b.*\bwatch(?:es|ing)?\b/i.test(text)) {
    const proposal = simpleCommand(
      text,
      f.nodes.filter((n) => n.type === "channel").map((n) => n.path),
    );
    if (proposal) return watchPlan(f, proposal);
  }
}
