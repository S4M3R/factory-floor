import { profileAvatar } from "@/lib/personal";
import { GripVertical, Inbox, Square, ChevronRight } from "lucide-react";
import {
  displayName,
  isInbox,
  type Agent,
  type Channel,
  type Factory,
} from "@/lib/factory";
import type { Queue, Snapshot } from "@/lib/live";
import { Logo } from "./parts";

export type Reusable = Agent | Channel;
export const stationMime = "application/x-factory-station";

export function StationList({
  f,
  others,
  selected,
  queues,
  avatars,
  inspect,
  drag,
  locked,
  insert,
}: {
  f: Factory;
  others: Factory[];
  selected?: string;
  queues: Map<string, Queue>;
  avatars: Snapshot["avatars"];
  inspect: (id: string) => void;
  drag: (n?: Reusable) => void;
  locked: boolean;
  insert: (n: Reusable) => void;
}) {
  function row(n: Reusable, local: boolean) {
    const count = local ? queues.get(n.id)?.active.length : 0;
    const label = displayName(n);
    return (
      <button
        data-station={local ? n.id : undefined}
        key={n.id}
        className={
          "row station-row " + (local && selected === n.id ? "current" : "")
        }
        draggable={!locked}
        title={
          (n.type === "channel" ? n.path : label) +
          " · Drag onto canvas to reuse"
        }
        onDragStart={(event) => {
          drag(n);
          event.dataTransfer.effectAllowed = "copy";
          event.dataTransfer.setData(stationMime, n.id);
        }}
        onDragEnd={() => drag()}
        onClick={() => (local ? inspect(n.id) : insert(n))}
      >
        <GripVertical className="station-grip" />
        {n.type === "agent" ? (
          <Logo agent={n} size={17} avatar={profileAvatar(n, avatars)} />
        ) : isInbox(n.path) ? (
          <Inbox />
        ) : (
          <Square />
        )}
        <span>{label}</span>
        {!!count && <small>{count}</small>}
      </button>
    );
  }
  const channels = f.nodes.filter((n) => n.type === "channel");
  const agents = f.nodes.filter((n) => n.type === "agent");
  return (
    <div className="scroll station-list">
      <p>Drag onto the canvas to reuse</p>
      {channels.length > 0 && (
        <section>
          <h2>
            Channels <span>{channels.length}</span>
          </h2>
          {channels.map((n) => row(n, true))}
        </section>
      )}
      {agents.length > 0 && (
        <section>
          <h2>
            Agents <span>{agents.length}</span>
          </h2>
          {agents.map((n) => row(n, true))}
        </section>
      )}
      {others.some((v) =>
        v.nodes.some((n) => n.type === "agent" || n.type === "channel"),
      ) && (
        <section>
          <h2>Other factories</h2>
          {others.map((factory) => {
            const nodes = factory.nodes.filter(
              (n) => n.type === "agent" || n.type === "channel",
            );
            return (
              nodes.length > 0 && (
                <details key={factory.id}>
                  <summary className="row">
                    <ChevronRight />
                    <span>{factory.name}</span>
                  </summary>
                  {nodes.map((n) => row(n, false))}
                </details>
              )
            );
          })}
        </section>
      )}
    </div>
  );
}
