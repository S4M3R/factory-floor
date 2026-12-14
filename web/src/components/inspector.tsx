import { AgentExecution } from "./agent-execution";
import { profileAvatar } from "@/lib/personal";
import { AgentSchedule } from "./agent-schedule";
import { VideoPlayer } from "./video-player";
import { PersonPhoto } from "./person-photo";
import { PersonReview } from "./person-review";
import { PersonalFields } from "./personal";
import { modelForKind, modelOptions } from "@/lib/models";
import { modelInput } from "@/lib/voice/model-input";
import { useRuntime } from "./runtime";
import { ChannelPanel } from "./channel";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Plus, Trash2, X } from "lucide-react";
import {
  kinds,
  isPersonal,
  operations,
  monidURL,
  sources,
  toolIcon,
  isInbox,
  types,
  displayName,
  factorySchema,
  toolUrl,
  type Factory,
  type Station,
  type Agent,
  type Kind,
} from "@/lib/factory";
import { elapsed, presence, summarize, type Snapshot } from "@/lib/live";
import { McpLabel, ToolDetails } from "./mcp";
import { Logo } from "./parts";

type Props = {
  f: Factory;
  id: string;
  task?: string;
  tool?: number;
  snapshot: Snapshot;

  status: string;
  inspect: (id?: string) => void;
  change: (f: Factory) => void;
  share: (path: string) => void;
  discard: () => void;
};
function Field({
  label,
  value,
  update,
  multi = false,
  limit = 160,
  validate,
}: {
  label: string;
  value: string;
  update: (s: string) => void;
  multi?: boolean;
  limit?: number;
  validate?: (s: string) => boolean;
}) {
  const [text, set] = useState(value);
  const invalid = validate && text !== value && !validate(text);
  const props = {
    value: text,
    maxLength: limit,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      set(e.target.value),
    onBlur: () => {
      if (!invalid && text !== value) update(text);
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !multi && e.currentTarget instanceof HTMLElement)
        e.currentTarget.blur();
    },
  };
  return (
    <label>
      {label}
      {multi ? <textarea {...props} /> : <input {...props} />}{" "}
      {invalid && <small>Invalid or duplicate value · unsaved</small>}
    </label>
  );
}
function ModelPicker({
  agent,
  update,
}: {
  agent: Agent;
  update: (id: string) => void;
}) {
  const options = modelOptions(agent.kind);
  const [custom, setCustom] = useState(
    !options.some((o) => o.id === agent.model),
  );
  return (
    <>
      <label>
        Model
        <select
          value={custom ? "" : agent.model}
          onChange={(event) => {
            const id = event.target.value;
            setCustom(!id);
            if (id) update(id);
          }}
        >
          {options.map(({ name, id }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
          <option value="">Other model…</option>
        </select>
      </label>
      {custom && (
        <Field
          label={
            agent.kind === "droid" ? "Factory model ID" : "AI Gateway model ID"
          }
          value={agent.model}
          validate={(id) => !!modelInput(agent, id)}
          update={(id) => {
            const model = modelInput(agent, id);
            if (model) update(model);
          }}
        />
      )}
    </>
  );
}

function AgentFields({
  n,
  set,
  tool,
}: {
  n: Agent;
  set: (a: Agent) => void;
  tool?: number;
}) {
  const [name, setName] = useState(""),
    [url, setUrl] = useState("");
  const { run } = useRuntime();
  const sandboxRun = run?.sandboxes?.[n.id];
  const paused = n.schedule && { ...n.schedule, enabled: false };
  const chosen = useRef<HTMLDivElement>(null);
  useEffect(() => {
    chosen.current?.scrollIntoView({
      block: tool === -1 ? "center" : "nearest",
    });
  }, [tool, n.id]);

  const valid =
    name.trim() &&
    url &&
    toolUrl.safeParse(url).success &&
    !n.tools.some((t) => t.name.toLowerCase() === name.trim().toLowerCase());
  return (
    <div className="fields">
      <Field
        key={n.name}
        label="Profile name"
        value={n.name}
        limit={70}
        validate={(s) => !!s.trim()}
        update={(name) => set({ ...n, name: name.trim() })}
      />
      <label>
        Agent type
        <select
          value={n.kind}
          onChange={(e) => {
            const kind = e.target.value as Kind;
            set({
              ...n,
              kind,
              model: modelForKind(n, kind),
              schedule: paused,
              picture: n.kind === "person" ? undefined : n.picture,
            });
          }}
        >
          {kinds
            .filter((kind) => !isPersonal(kind))
            .map((k) => (
              <option key={k} value={k}>
                {types[k].label}
              </option>
            ))}
        </select>
      </label>
      {n.kind !== "person" && (
        <label>
          Operation
          <select
            value={n.operation ?? "write"}
            onChange={(e) =>
              set({
                ...n,
                operation: e.target.value as Agent["operation"],
                schedule: paused,
              })
            }
          >
            {operations.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
      )}
      {n.kind === "person" ? (
        <>
          <PersonPhoto agent={n} update={(picture) => set({ ...n, picture })} />
          <Field
            key={"initials:" + n.initials}
            label="Initials"
            value={n.initials ?? ""}
            limit={3}
            update={(initials) => set({ ...n, initials })}
          />
        </>
      ) : (
        <ModelPicker
          key={JSON.stringify([n.id, n.kind, n.model])}
          agent={n}
          update={(model) => set({ ...n, model })}
        />
      )}
      <Field
        key={"instructions:" + n.instructions}
        multi
        label="Instructions"
        value={n.instructions}
        limit={4000}
        update={(instructions) => set({ ...n, instructions })}
      />
      {n.kind !== "person" && (
        <div className="sandbox-section" ref={tool === -1 ? chosen : null}>
          {n.kind === "droid" && !n.operation && (
            <>
              <button
                type="button"
                aria-pressed={!!n.webResearch}
                onClick={() => set({ ...n, webResearch: !n.webResearch })}
              >
                Web research · {n.webResearch ? "On" : "Off"}
              </button>
              <p>
                Search the public web and read source pages with WebSearch and
                FetchUrl.
              </p>
            </>
          )}
          {n.kind === "droid" && n.operation === "edit" && (
            <>
              <h3>Skills</h3>
              <button
                type="button"
                aria-pressed={!!n.reelSkill}
                onClick={() =>
                  set({
                    ...n,
                    reelSkill: n.reelSkill ? undefined : "agustin-reels-v11",
                  })
                }
              >
                Agustín Reels V11 · {n.reelSkill ? "On" : "Off"}
              </button>
              <p>
                Recorded reels use cloud transcription, timed captions and
                personal B-roll.
              </p>
            </>
          )}
          {n.kind === "droid" && n.operation === "edit" && n.reelSkill && (
            <>
              <button
                type="button"
                aria-pressed={!!n.reelMusic}
                onClick={() => set({ ...n, reelMusic: !n.reelMusic })}
              >
                ElevenLabs music · {n.reelMusic ? "On" : "Off"}
              </button>
              <p>
                Generate up to 20 seconds of instrumental music per run and loop
                it under your voice. Uses ElevenLabs credits.
              </p>
            </>
          )}
          {n.sandbox && <h3>Vercel Sandbox</h3>}
          {n.sandbox ? (
            <>
              <Field
                label="Repo or image"
                value={n.sandbox.repo}
                validate={(v) => !!v.trim()}
                update={(repo) =>
                  set({ ...n, sandbox: { ...n.sandbox!, repo } })
                }
              />
              <label>
                Status
                <select
                  value={n.sandbox.status}
                  onChange={(e) =>
                    set({
                      ...n,
                      sandbox: {
                        ...n.sandbox!,
                        status:
                          e.target.value === "ready" ? "ready" : "disabled",
                      },
                    })
                  }
                >
                  <option>ready</option>
                  <option>disabled</option>
                </select>
              </label>
              <div className="spec">
                <span>has</span>6 themes · 3 formats · ffmpeg
              </div>
              {sandboxRun?.artifactUrl && (
                <VideoPlayer
                  title={sandboxRun.title}
                  src={sandboxRun.artifactUrl}
                />
              )}
              <button onClick={() => set({ ...n, sandbox: undefined })}>
                Remove sandbox
              </button>
            </>
          ) : (
            <button
              className="add"
              onClick={() =>
                set({
                  ...n,
                  sandbox: {
                    kind: "vercel",
                    repo: "zelto/video-creation",
                    status: "ready",
                  },
                })
              }
            >
              + Add Vercel Sandbox
            </button>
          )}
        </div>
      )}
      {n.tools.length > 0 && <h3>MCP servers & tools</h3>}
      {n.tools.map((t, i) => {
        const patch = (patch: Partial<typeof t>) =>
          set({
            ...n,
            tools: n.tools.map((v, j) => (j === i ? { ...v, ...patch } : v)),
          });
        return (
          <div
            className={"server " + (tool === i ? "focused" : "")}
            key={t.name}
            ref={i === tool ? chosen : null}
          >
            <div className="flex items-center gap-2">
              <McpLabel spec={t} />
              <button
                title={"Remove " + t.name}
                onClick={() =>
                  set({
                    ...n,
                    tools: n.tools.filter((_, index) => i !== index),
                  })
                }
              >
                <X />
              </button>
            </div>
            <ToolDetails key={JSON.stringify(t)} spec={t} />
            <Field
              label="Name"
              value={t.name}
              limit={70}
              validate={(s) =>
                !!s.trim() &&
                !n.tools.some(
                  (v, j) =>
                    j !== i && v.name.toLowerCase() === s.trim().toLowerCase(),
                )
              }
              update={(name) => patch({ name: name.trim() })}
            />
            <Field
              label="Icon URL · optional"
              value={t.icon ?? ""}
              validate={(value) => !value || toolIcon.safeParse(value).success}
              update={(icon) => patch({ icon: icon || undefined })}
            />
            {t.url !== monidURL && (
              <Field
                label="Auth reference · env:MCP_…"
                value={t.auth ?? ""}
                validate={(v) => !v || /^env:MCP_[A-Z0-9_]+$/.test(v)}
                update={(auth) => patch({ auth: auth || undefined })}
              />
            )}
            <Field
              key={t.url}
              label={
                t.url === monidURL
                  ? "API URL"
                  : t.url
                    ? "URL"
                    : "URL · not configured"
              }
              value={t.url}
              limit={500}
              validate={(s) => !!s && toolUrl.safeParse(s).success}
              update={(url) =>
                set({
                  ...n,
                  tools: n.tools.map((v, index) =>
                    index === i ? { ...v, url } : v,
                  ),
                })
              }
            />
          </div>
        );
      })}
      <div className="picker">
        <h3>Add MCP server</h3>
        {sources.map((server) => {
          const added = n.tools.some(
            (t) =>
              t.url === server.url ||
              t.name.toLowerCase() === server.name.toLowerCase(),
          );
          return (
            <button
              key={server.url}
              disabled={added}
              onClick={() => set({ ...n, tools: [...n.tools, server] })}
            >
              <McpLabel spec={server} />
              <span>{added ? "✓ Added" : "+ Add"}</span>
            </button>
          );
        })}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) {
            set({ ...n, tools: [...n.tools, { name: name.trim(), url }] });
            setName("");
            setUrl("");
          }
        }}
      >
        <input
          placeholder="Server name"
          maxLength={70}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          placeholder="https://…/mcp"
          value={url}
          onChange={(e) => setUrl(e.target.value.trim())}
        />
        {valid && (
          <div className="flex gap-2 items-center">
            <McpLabel spec={{ name, url }} />
          </div>
        )}
        <p>Use an approved HTTPS endpoint for a custom server.</p>
        <button className="add" disabled={!valid}>
          <Plus /> Add custom server
        </button>
      </form>
    </div>
  );
}
export function Inspector({
  f,
  id,
  task,
  tool,
  snapshot,
  status,
  inspect,
  change,
  discard,
  share,
}: Props) {
  const { executions, unavailable, run } = useRuntime();
  const n = f.nodes.find((n) => n.id === id),
    edge = f.edges.find((e) => e.id === id);
  const withNode = (node: Station) => {
    const nodes = f.nodes.map((v) => (v.id === id ? node : v));
    const edges =
      node.type === "channel"
        ? f.edges.map((e) =>
            e.target === id
              ? {
                  ...e,
                  kind: isInbox(node.path)
                    ? ("pings me" as const)
                    : ("hands off to" as const),
                }
              : e,
          )
        : f.edges;
    return { ...f, nodes, edges };
  };
  const replace = (node: Station) => change(withNode(node));
  const agents = f.nodes.filter((a) => a.type === "agent");
  const { queues, bottleneck } = summarize(f, snapshot);
  const queue = queues.get(id);
  const ids = (index: string) =>
    displayName(f.nodes.find((v) => v.id === index)!);
  const links = f.edges.filter((e) => e.source === id || e.target === id);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tool === undefined) card.current?.scrollIntoView({ block: "start" });
  }, [id, tool]);
  if (n?.type === "channel" && queue)
    return (
      <ChannelPanel
        factory={f.id}
        key={n.path}
        droids={agents.filter(
          (a) =>
            a.kind === "droid" &&
            f.edges.some(
              (e) =>
                e.target === a.id &&
                f.nodes.some(
                  (c) =>
                    c.id === e.source &&
                    c.type === "channel" &&
                    c.path === n.path,
                ),
            ),
        )}
        openDroid={(agent) => inspect(agent)}
        path={n.path}
        share={() => share(n.path)}
        queue={queue}
        snapshot={snapshot}

        status={status}
        task={task}
        close={() => inspect()}
      >
        <div className="fields">
          <Field
            key={n.path}
            label="Board channel"
            value={n.path}
            limit={180}
            validate={(path) =>
              factorySchema.safeParse(withNode({ ...n, path })).success
            }
            update={(path) => replace({ ...n, path })}
          />
          {f.nodes.some(
            (v) => v.type === "channel" && v.id !== id && v.path === n.path,
          ) ? (
            <p>
              Shared queue. Changing this path or removing this box affects only
              this placement.
            </p>
          ) : (
            <p>Use factory/… for a queue or people/… for an inbox.</p>
          )}
          {bottleneck === id && (
            <small>
              Bottleneck · {queue.count} queued · oldest {elapsed(queue.oldest)}
            </small>
          )}
          {links.map((e) => (
            <button
              key={e.id}
              className="link-row"
              onClick={() => inspect(e.id)}
            >
              {ids(e.source)} → {ids(e.target)}
            </button>
          ))}
          <button className="delete" onClick={discard}>
            <Trash2 />
            Remove from canvas
          </button>
        </div>
      </ChannelPanel>
    );
  return (
    <aside className="inspector">
      <header>
        <h2>
          {n?.type === "agent"
            ? "Parts list · Agents"
            : edge
              ? "Connection"
              : n?.type}
        </h2>
        <button title="Close inspector" onClick={() => inspect()}>
          <X />
        </button>
      </header>
      <div className="scroll">
        {n?.type === "agent" &&
          agents.map((a, i) => {
            const active = a.id === id;
            const watches = f.edges
              .filter((e) => e.target === a.id)
              .map((e) => "#" + ids(e.source))
              .join(", ");
            const state = presence(a, snapshot)?.state ?? "offline";
            return (
              <div
                key={a.id}
                className={"record " + (active ? "current" : "")}
                ref={active ? card : null}
              >
                <button className="record-head" onClick={() => inspect(a.id)}>
                  <span className="index">{i + 1}</span>
                  <Logo
                    agent={a}
                    size={28}
                    avatar={profileAvatar(a, snapshot.avatars)}
                  />
                  <span>
                    <b>{a.name}</b>
                    <br />
                    {types[a.kind].label} · {types[a.kind].runs}
                  </span>
                  <ChevronDown size={14} />
                </button>
                {a.kind === "person" ? (
                  <>
                    <PersonReview
                      f={f}
                      id={a.id}
                      queues={queues}
                      inspect={inspect}
                    />
                    {active && <AgentFields n={a} set={replace} tool={tool} />}
                  </>
                ) : isPersonal(a.kind) ? (
                  active ? (
                    <PersonalFields
                      f={f}
                      a={a}
                      snapshot={snapshot}
                      change={change}
                    />
                  ) : (
                    <div className="spec">
                      <span>status</span>
                      <strong className={state}>
                        {state === "offline" ? "Waiting for Board" : state}
                      </strong>
                      {watches && (
                        <>
                          <span>watches</span>
                          <div>{watches}</div>
                        </>
                      )}
                    </div>
                  )
                ) : (
                  <>
                    <div className="spec">
                      {a.model && (
                        <>
                          <span>model</span>
                          {a.model}
                        </>
                      )}
                      {a.tools.length > 0 && (
                        <>
                          <span>tools</span>
                          <div className="summary-tools">
                            {a.tools.map((t) => (
                              <span key={t.name}>
                                <McpLabel spec={t} />
                              </span>
                            ))}
                          </div>
                        </>
                      )}
                      <span>status</span>
                      <strong className={state}>{state}</strong>
                      {a.schedule && a.operation !== "monitor" && (
                        <>
                          <span>cron</span>
                          {a.schedule.enabled ? a.schedule.cron : "Paused"}
                        </>
                      )}
                    </div>
                    {active && (
                      <AgentExecution
                        agent={a}
                        report={executions[a.id]}
                        now={snapshot.now}
                        unavailable={unavailable}
                      />
                    )}
                    {active && (
                      <RunHistory
                        agent={a}
                        now={snapshot.now}
                        reports={Object.values(run?.tasks ?? {}).filter(
                          (r) =>
                            r.agentId === a.id &&
                            r.taskId !== executions[a.id]?.taskId,
                        )}
                      />
                    )}
                    {active && a.operation !== "monitor" && (
                      <div className="fields">
                        <AgentSchedule
                          key={JSON.stringify([a.operation, a.schedule])}
                          factory={f}
                          agent={a}
                          update={(schedule) => replace({ ...a, schedule })}
                        />
                      </div>
                    )}
                    {active && <AgentFields n={a} set={replace} tool={tool} />}
                  </>
                )}
              </div>
            );
          })}
        {edge && (
          <div className="fields">
            <h3>{edge.kind}</h3>
            {ids(edge.source)} → {ids(edge.target)}
            {edge.kind === "watches" && (
              <Field
                label="Label filter"
                value={edge.filter ?? ""}
                limit={300}
                update={(filter) =>
                  change({
                    ...f,
                    edges: f.edges.map((e) =>
                      e.id === edge.id ? { ...e, filter } : e,
                    ),
                  })
                }
              />
            )}
          </div>
        )}
        {links.length > 0 && (
          <div className="fields">
            <h3>Connections</h3>
            {links.map((e) => (
              <button
                key={e.id}
                className="link-row"
                onClick={() => inspect(e.id)}
              >
                {ids(e.source)} → {ids(e.target)}
                <span>{e.kind}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <button className="delete" onClick={discard}>
        <Trash2 /> Delete {n?.type ?? "connection"}
      </button>
    </aside>
  );
}

function RunHistory({
  agent,
  now,
  reports,
}: {
  agent: Agent;
  now: number;
  reports: import("@/lib/live").SandboxRun[];
}) {
  if (!reports.length) return null;
  return (
    <details className="execution-history">
      <summary>Previous runs ({reports.length})</summary>
      {reports.map((report) => (
        <AgentExecution
          key={report.taskId}
          agent={agent}
          report={report}
          now={now}
          unavailable={false}
        />
      ))}
    </details>
  );
}
