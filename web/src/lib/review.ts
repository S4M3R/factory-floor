import {
  contentPrefix,
  displayName,
  type Agent,
  type Factory,
} from "./factory";
import { recording } from "./recording";

export const originalAccount = "its original Board account";

export function matchesLabels(
  filter: string | undefined,
  labels: Record<string, string>,
) {
  if (!filter?.trim()) return true;
  const [k, ...values] = filter.trim().split("=");
  return values.length
    ? labels[k] === values.join("=")
    : Object.hasOwn(labels, k);
}

// An unassigned pool task can be claimed by ID without managing its owner.
// Never take an assignment, a directed worker trigger or another editor's work.
export function readyReviewer(
  f: Factory,
  path: string,
  task: {
    state: string;
    assignee?: string | null;
    managedBy?: string;
    labels?: Record<string, string>;
  },
) {
  if (
    task.state !== "ready" ||
    task.assignee ||
    task.labels?.["factory.worker"] ||
    (task.managedBy && task.managedBy !== originalAccount) ||
    !path.startsWith(contentPrefix) ||
    path === recording
  )
    return;
  const person = f.nodes.find(
    (n): n is Agent =>
      n.type === "agent" &&
      n.kind === "person" &&
      f.edges.some(
        (e) =>
          e.target === n.id &&
          e.kind === "watches" &&
          matchesLabels(e.filter, task.labels ?? {}) &&
          f.nodes.some(
            (c) => c.id === e.source && c.type === "channel" && c.path === path,
          ),
      ),
  );
  if (!person) return;
  const destinations = f.nodes.filter(
    (n) =>
      n.type === "channel" &&
      f.edges.some((e) => e.source === person.id && e.target === n.id),
  );
  if (
    !destinations.length ||
    destinations.some(
      (n) => n.type !== "channel" || !n.path.startsWith(contentPrefix),
    )
  )
    return;
  return {
    person,
    to: destinations.map((n) => "#" + displayName(n)).join(", "),
  };
}
