import { useGuest } from "@/lib/workspace";
import { picture } from "@/lib/picture";
import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  Copy,
  X,
  Plus,
  Search,
} from "lucide-react";
import {
  connect,
  isInbox,
  isPersonal,
  makeAgent,
  newId,
  personalKinds,
  remove,
  types,
  type Agent,
  type Factory,
  type Kind,
} from "@/lib/factory";
import {
  accessFor,
  profileAvatar,
  avatarRequest,
  boardName,
  instructions,
  routes,
  validProfile,
} from "@/lib/personal";
import { elapsed, presence, type Snapshot } from "@/lib/live";
import { Logo } from "./parts";
import { canShareProfile, placeAgent, reusableAgents } from "@/lib/reuse";
import { PersonalAccess } from "./personal-access";
import { Webhook } from "./webhook";
import "./personal.css";

const descriptions = {
  eve: "Runs on Vercel",
  droid: "Runs in a sandbox",
  builtin: "Runs on AI Gateway",
  grok: "Your Bot at xAI",
  dot: "OpenAI · ChatGPT",
  duet: "Anthropic",
  poke: "Personal assistant",
  selfhosted: "OpenClaw / Hermes",
  claude: "On your laptop or in the cloud",
  codex: "On your laptop or in the cloud",
  other: "Any compatible MCP client",
};
const groups = [
  ["Runs in your factory", ["eve", "droid", "builtin"]],
  ["Personal agents · they run themselves", personalKinds],
] as const;
type Props = {
  f: Factory;
  snapshot: Snapshot;
  change: (next: Factory) => void;
};
export function AgentPicker({
  f,
  list,
  snapshot,
  change,
  close,
  x,
  y,
}: Props & { list: Factory[]; close: () => void; x: number; y: number }) {
  const [query, setQuery] = useState("");
  const existing = reusableAgents(list);
  const matches = existing.filter(({ agent, factory }) =>
    [agent.name, boardName(agent), types[agent.kind].label, factory.name].some(
      (s) => s.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  const [draft, setDraft] = useState<Factory>();
  const [id] = useState(newId);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function choose(kind: Kind) {
    let i = f.nodes.filter((n) => n.type === "agent").length + 1;
    while (f.nodes.some((n) => n.type === "agent" && n.name === "agent-" + i))
      i++;
    let name: string = types[kind].label;
    if (!isPersonal(kind)) name = "agent-" + i;
    else if (f.nodes.some((n) => n.type === "agent" && n.name === name))
      name += " " + i;
    const agent = makeAgent(id, name, kind, x, y);
    const next = { ...f, nodes: [...f.nodes, agent] };
    if (!isPersonal(kind)) return change(next);
    setDraft(next);
  }
  const a = draft?.nodes.find((n) => n.id === id);
  return (
    <dialog
      ref={dialog}
      aria-label="Add an agent"
      className={
        "agent-dialog panel" +
        (draft ? " connecting" : existing.length ? " with-agents" : "")
      }
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget && !e.currentTarget.matches(":hover"))
          close();
      }}
    >
      <header>
        {draft && (
          <button
            title="Back to agent types"
            onClick={() => setDraft(undefined)}
          >
            <ChevronLeft />
          </button>
        )}
        <b>
          {a?.type === "agent"
            ? "Connect " + types[a.kind].label
            : "Add an agent"}
        </b>
        <button title="Close picker" onClick={close}>
          <X />
        </button>
      </header>
      {draft && a?.type === "agent" ? (
        <PersonalFields
          f={{ ...draft, revision: f.revision }}
          a={a}
          change={setDraft}
          snapshot={snapshot}
          done={change}
        />
      ) : (
        <div className="agent-choices">
          {existing.length > 0 && (
            <section className="reuse-agents">
              <h3>Use an existing agent</h3>
              <p>
                Keep the Board profile. Edit settings and wiring separately
                here. Set up any credentials for this placement.
              </p>
              {existing.length > 5 && (
                <label className="agent-search">
                  <Search aria-hidden />
                  <input
                    type="search"
                    aria-label="Find an existing agent"
                    placeholder="Search agents or factories"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              )}
              <div className="reuse-list">
                {matches.map(({ agent, factory }) => {
                  const handle = boardName(agent);
                  const avatar = profileAvatar(agent, snapshot.avatars);
                  return (
                    <button
                      key={factory.id + ":" + agent.id}
                      className="kind-row reuse-row"
                      title={
                        agent.name +
                        " · " +
                        types[agent.kind].label +
                        " · " +
                        factory.name
                      }
                      onClick={() => change(placeAgent(f, agent, id, x, y))}
                    >
                      <Logo agent={agent} avatar={avatar} size={34} />
                      <span className="reuse-label">
                        <b>{agent.name}</b>
                        <small>
                          {types[agent.kind].label} · {factory.name}
                        </small>
                        {isPersonal(agent.kind) && handle && (
                          <small>@{handle}</small>
                        )}
                      </span>
                      <Plus />
                    </button>
                  );
                })}
                {!matches.length && (
                  <p role="status">No agents match your search.</p>
                )}
              </div>
            </section>
          )}
          <div className="agent-groups">
            {groups.map(([label, kinds]) => (
              <section key={label}>
                <h3>{label}</h3>
                {kinds.map((k) => (
                  <button
                    key={k}
                    className="kind-row"
                    onClick={() => choose(k)}
                  >
                    <Logo
                      agent={makeAgent(id, types[k].label, k, x, y)}
                      size={31}
                    />
                    <span>
                      <b>{types[k].label}</b>
                      <small>{descriptions[k]}</small>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
              </section>
            ))}
            <p>Personal agents keep their own settings.</p>
          </div>
        </div>
      )}
    </dialog>
  );
}

function CopyBlock({ text }: { text: string }) {
  const [copied, setCopied] = useState("");
  return (
    <section>
      <div className="pa-line">
        <h3>Give this to your agent</h3>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied("Copied");
            } catch {
              setCopied("Select text below");
            }
            setTimeout(() => setCopied(""), 2000);
          }}
        >
          {copied === "Copied" ? <Check /> : <Copy />}
          {copied || "Copy"}
        </button>
      </div>
      <pre tabIndex={0}>{text}</pre>
    </section>
  );
}

export function PersonalFields({
  f,
  a,
  snapshot,
  change,
  done,
}: Props & { a: Agent; done?: (next: Factory) => void }) {
  const guest = useGuest();
  const [name, setName] = useState(a.name);
  const [profile, setProfile] = useState(a.profile);
  const [error, setError] = useState("");
  const [uploading, upload] = useState(false);
  const saveHook = useRef<() => Promise<boolean>>(null);
  const [pending, setPending] = useState(false);
  const agent = { ...a, name: name.trim(), profile: profile || undefined };
  const handle = boardName(agent);
  const shared = f.nodes.filter(
    (n): n is Agent =>
      n.type === "agent" && n.id !== a.id && boardName(n) === handle,
  );
  const duplicate = shared.some((n) => !canShareProfile(agent, n));
  const access = accessFor(agent);
  const avatar = profileAvatar(agent, snapshot.avatars);
  const qualified = access === "mcp" && handle.includes("/");
  const valid =
    agent.name &&
    profile !== "" &&
    validProfile.test(handle) &&
    !duplicate &&
    !qualified;
  const state = valid ? presence(agent, snapshot) : undefined;
  const placements = f.nodes
    .filter((n) => n.type === "channel")
    .filter((n) => n.path.startsWith("factory/"));
  const byId = new Map(placements.map((c) => [c.id, c.path]));
  const channels = placements.filter(
    (c, i) => placements.findIndex((p) => p.path === c.path) === i,
  );
  const watching = routes(f, a, true);
  const onDemand = a.kind === "grok" && !watching.length;
  const ready = !!watching.length || (onDemand && access === "cli");
  const updated = (patch: Partial<Agent>) => ({
    ...f,
    nodes: f.nodes.map((n) => (n.id === a.id ? { ...a, ...patch } : n)),
  });
  function commit() {
    if (
      !done &&
      valid &&
      (a.name !== agent.name || a.profile !== agent.profile)
    )
      change(updated(agent));
  }
  const current = useRef({ change, updated });
  useEffect(() => {
    current.current = { change, updated };
    return () => {
      current.current.change = () => {};
    };
  });
  async function uploadPicture(file: File) {
    upload(true);
    setError("");
    try {
      const url = await picture(file);
      current.current.change(current.current.updated({ picture: url }));
    } catch {
      setError("Choose a smaller PNG, JPEG or WebP image.");
    } finally {
      upload(false);
    }
  }
  const publicBase =
    process.env.NEXT_PUBLIC_FACTORY_URL ||
    (location.protocol === "https:"
      ? location.origin
      : "https://sleigh-the-backlog.vercel.app");
  return (
    <div
      className="pa-fields"
      onPaste={(e) => {
        const file = Array.from(e.clipboardData.files).find((file) =>
          file.type.startsWith("image/"),
        );
        if (file) {
          e.preventDefault();
          void uploadPicture(file);
        }
      }}
    >
      <div className="pa-method">
        {(["mcp", "cli"] as const).map((mode) => (
          <button
            key={mode}
            aria-pressed={access === mode}
            onClick={() => change(updated({ access: mode }))}
          >
            {mode === "cli" ? "CLI + Board skill" : "Remote MCP"}
          </button>
        ))}
      </div>
      {!guest &&
        access === "mcp" &&
        (onDemand ? (
          <small role="status">
            Remote MCP requires an input task. Choose CLI + Board skill to send
            tasks on demand.
          </small>
        ) : (
          <PersonalAccess factory={f.id} agent={a.id} />
        ))}
      <div className="pa-identity">
        <Logo agent={a} avatar={avatar} size={48} />
        <div>
          <input
            aria-label="Agent name"
            maxLength={70}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commit}
          />
          <div className="pa-line">
            <label className="upload">
              Upload or paste picture
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  e.target.value = "";
                  await uploadPicture(file);
                }}
              />
            </label>
            {a.picture && (
              <button onClick={() => change(updated({ picture: undefined }))}>
                {a.kind === "grok" ? "Use Board picture" : "Use logo"}
              </button>
            )}
          </div>
        </div>
      </div>
      {a.kind === "grok" &&
        !a.picture &&
        valid &&
        (avatar && avatar !== "/logos/grok.svg" ? (
          <small>Using your bot’s Board picture · updates automatically</small>
        ) : (
          access === "cli" && (
            <details>
              <summary>Let Grok set its picture</summary>
              <small>
                Paste this request into your bot’s chat. It posts one profile
                update to Board. You can also upload the picture here.
              </small>
              <CopyBlock text={avatarRequest(f, agent)} />
            </details>
          )
        ))}
      {error && <small role="alert">{error}</small>}
      {a.picture?.startsWith("data:") && (
        <small>
          After saving, Board can load this picture from a public URL.
        </small>
      )}
      <label className="pa-input">
        Board profile
        <input
          aria-label="Board profile"
          value={profile ?? handle}
          maxLength={128}
          onBlur={commit}
          onChange={(e) => setProfile(e.target.value.toLowerCase().trim())}
        />
      </label>
      {valid && shared.length > 0 && (
        <small>
          Shared Board profile · This placement has its own wiring and access.
        </small>
      )}
      {!valid && (
        <small role="alert">
          {qualified
            ? "Use a short Board profile for MCP. Choose CLI to use a personal handle."
            : duplicate
              ? "A different agent type uses this profile. Choose another profile."
              : "Enter a name and a profile starting with a letter. Use letters, digits and hyphens."}
        </small>
      )}
      {!done && (
        <label>
          What it does
          <textarea
            maxLength={800}
            defaultValue={a.note}
            placeholder="Add a note…"
            onBlur={(e) => {
              if (e.target.value !== (a.note ?? ""))
                change(updated({ note: e.target.value }));
            }}
          />
        </label>
      )}
      {onDemand && access === "cli" && (
        <small className="pa-on-demand">
          On demand · Grok needs Vercel CLI access. Choose a handoff now or
          connect one later.
        </small>
      )}
      {channels.length
        ? [true, false].map((input) => {
            const selected = f.edges.flatMap((edge) => {
              if ((input ? edge.target : edge.source) !== a.id) return [];
              const path = byId.get(input ? edge.source : edge.target);
              return path ? [{ path, edge }] : [];
            });
            const label = input ? "Watches" : "Hands off to";
            return (
              <div className="pa-input" key={label}>
                <span>{label}</span>
                <div className="pa-wires">
                  {selected.map(({ path, edge }) => (
                    <button
                      key={edge.id}
                      title={path}
                      onClick={() => change(remove(f, edge.id))}
                    >
                      #{path.split("/").at(-1)}
                      {isInbox(path) ? " · inbox" : ""}
                      <X />
                    </button>
                  ))}
                  {selected.length < channels.length && (
                    <select
                      aria-label={label}
                      value=""
                      onChange={(e) =>
                        change(
                          input
                            ? connect(f, e.target.value, a.id)
                            : connect(f, a.id, e.target.value),
                        )
                      }
                    >
                      <option value="" disabled>
                        {selected.length
                          ? "+ Add channel"
                          : input && a.kind !== "grok"
                            ? "Choose channel"
                            : "Optional"}
                      </option>
                      {channels
                        .filter((c) => !selected.some((s) => s.path === c.path))
                        .map((c) => (
                          <option value={c.id} key={c.id}>
                            {c.path}
                            {isInbox(c.path) ? " (your inbox)" : ""}
                          </option>
                        ))}
                    </select>
                  )}
                </div>
              </div>
            );
          })
        : !onDemand && (
            <small>
              Add a factory channel on the canvas to start watching tasks.
            </small>
          )}
      {valid && ready && (
        <CopyBlock text={instructions(f, agent, publicBase)} />
      )}
      {!done && ready && (
        <small>
          Share updated instructions after changing the wiring or profile.
        </small>
      )}
      {!guest && !onDemand && (
        <Webhook
          factory={f.id}
          agent={a.id}
          channel={watching[0]?.path}
          adding={!!done}
          ref={saveHook}
        />
      )}
      <div className={"pa-status" + (state?.at ? " seen" : "")} role="status">
        {state?.at ? (
          <span title={new Date(state.at).toLocaleString()}>
            Connected · last seen {elapsed(snapshot.now - state.at)} ago
          </span>
        ) : onDemand ? (
          "Presence appears after the first Board task."
        ) : (
          "Waiting for it to show up on Board…"
        )}
      </div>
      {done && (
        <button
          className="pa-submit"
          disabled={!valid || uploading || pending || !ready}
          onClick={async () => {
            setPending(true);
            if (!saveHook.current || (await saveHook.current()))
              done(updated({ ...agent, profile: handle }));
            setPending(false);
          }}
        >
          <Plus />
          Add to canvas
        </button>
      )}
    </div>
  );
}
