import type { Run } from "./control";
import type { Task } from "./live";
import { footage } from "./recording";

export function droidStatus(task: Task, runtime: Run | undefined) {
  const report = runtime?.tasks?.[task.id];
  const attempt =
    task.state !== "ready" &&
    task.state !== "waiting" &&
    report?.taskId === task.id &&
    report.epoch === task.epoch
      ? report
      : undefined;
  const missing =
    task.path === footage &&
    task.state === "failed" &&
    /^Add a clip or a Google Drive link/.test(task.result ?? "");
  let headline: string;
  switch (task.state) {
    case "ready":
      headline = task.until
        ? "Lease expired · waiting for pickup"
        : "Not picked up";
      break;
    case "waiting":
      headline = "Waiting for prerequisites";
      break;
    case "blocked":
      headline = "Waiting for input";
      break;
    case "claimed":
      headline = "Picked up";
      break;
    case "completed":
      headline = "Completed";
      break;
    case "failed":
      headline = missing ? "No clip · Droid did not start" : "Attempt failed";
      break;
    default:
      headline = task.state;
  }
  return { attempt, headline, missing };
}
