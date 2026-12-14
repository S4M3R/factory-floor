import {
  contentPrefix,
  displayName,
  type Channel,
  type Factory,
} from "@/lib/factory";
import type { Queue } from "@/lib/live";
import { reviewOrder, isApproval } from "@/lib/queue";
import { recording } from "@/lib/recording";

export function reviewInputs(f: Factory, id: string) {
  return f.nodes.filter(
    (n): n is Channel =>
      n.type === "channel" &&
      n.path.startsWith(contentPrefix) &&
      f.edges.some((e) => e.source === n.id && e.target === id),
  );
}

export function pendingReviews(
  f: Factory,
  id: string,
  queues: Map<string, Queue>,
) {
  const inputs = reviewInputs(f, id).filter((c) => c.path !== recording);
  const pending = reviewOrder(
    inputs.flatMap((c) => queues.get(c.id)?.active ?? []).filter(isApproval),
  );
  const first = inputs.find((c) => c.path === pending[0]?.path);
  return first && { count: pending.length, channel: first.id };
}

export function PersonReview({
  f,
  id,
  queues,
  inspect,
}: {
  f: Factory;
  id: string;
  queues: Map<string, Queue>;
  inspect: (id: string) => void;
}) {
  const inputs = reviewInputs(f, id);
  const outputs = f.nodes
    .filter(
      (n) =>
        n.type === "channel" &&
        f.edges.some((e) => e.target === n.id && e.source === id),
    )
    .map((n) => "#" + displayName(n))
    .join(", ");
  return (
    <div className="fields">
      {!inputs.length && (
        <p>
          Connect a content queue to this person to request approval before
          handoff.
        </p>
      )}
      {inputs.map((c) => {
        const count = queues.get(c.id)?.active.filter(isApproval).length;
        return (
          <div key={c.id}>
            <p>
              {c.path === recording
                ? "Attach your clip to the Linear issue and mark it Done."
                : outputs
                  ? "Approve to send work to " +
                    outputs +
                    ". Reject to stop it here."
                  : "Connect an output before approving tasks."}
            </p>
            <button
              className={"link-row person-inbox" + (count ? " pending" : "")}
              onClick={() => inspect(c.id)}
            >
              #{displayName(c)}
              <span>{count ? "Review " + count + " →" : "Open queue →"}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
