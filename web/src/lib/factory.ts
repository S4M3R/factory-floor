import { z } from "zod";

export const types = {
  eve: {
    label: "eve agent",
    runs: "Vercel",
    logo: "eve.svg",
    dash: "",
    width: 1.3,
  },
  person: { label: "Person", runs: "Human", logo: "", dash: "3 3", width: 1.6 },
  droid: {
    label: "Factory Droid",
    runs: "Vercel Sandbox",
    logo: "droid.svg",
    dash: "",
    width: 2,
  },
  claude: {
    label: "Claude Code",
    runs: "Self-managed",
    logo: "claude.svg",
    dash: "8 3",
    width: 1.9,
  },
  codex: {
    label: "Codex",
    runs: "Self-managed",
    logo: "codex.svg",
    dash: "1.5 3",
    width: 2,
  },
  builtin: {
    label: "Built-in",
    runs: "AI Gateway",
    logo: "builtin.svg",
    dash: "",
    width: 1,
  },
  dot: {
    label: "Dot",
    runs: "OpenAI",
    logo: "codex.svg",
    dash: "2 4",
    width: 1.9,
  },
  duet: {
    label: "Claude (Duet)",
    runs: "Anthropic",
    logo: "claude.svg",
    dash: "8 3",
    width: 1.9,
  },
  poke: {
    label: "Poke",
    runs: "Self-managed",
    logo: "poke.png",
    dash: "4 4",
    width: 1.8,
  },
  selfhosted: {
    label: "Self-hosted",
    runs: "Your server",
    logo: "openclaw.png",
    dash: "8 4",
    width: 1.8,
  },
  other: {
    label: "Other MCP agent",
    runs: "Self-managed",
    logo: "mcp.png",
    dash: "4 4",
    width: 1.8,
  },
  grok: {
    label: "Grok Bot",
    runs: "xAI cloud",
    logo: "grok.svg",
    dash: "9 3 2 3",
    width: 1.8,
  },
} as const;
export type Kind = keyof typeof types;
export const personalKinds = [
  "grok",
  "dot",
  "duet",
  "poke",
  "selfhosted",
  "claude",
  "codex",
  "other",
] as const;
export const isPersonal = (kind: Kind) => personalKinds.some((k) => k === kind);
export const kinds = Object.keys(types) as [Kind, ...Kind[]];
export const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[-_]+|-+$/g, "")
    .slice(0, 48);
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const position = { id, x: z.number(), y: z.number() };
const name = z.string().trim().min(1).max(70);
export const channelPath = z
  .string()
  .regex(
    /^(factory\/(?:[a-z0-9][a-z0-9_-]*\/)*[a-z0-9][a-z0-9_-]*|people\/[a-z0-9][a-z0-9_-]*)$/,
  )
  .max(180)
  .refine(
    (p) =>
      !/^factory\/[^/]+\/(config|presence|(?:runtime|activity)(?:-[a-z]+)?)$/.test(
        p,
      ),
  );
export const zernioURL = "https://mcp.zernio.com/mcp";
export const monidURL = "https://api.monid.ai/v1/run";
export const sources = [
  { name: "Zernio", url: zernioURL, icon: "/logos/mcp/zernio.svg" },
  { name: "monid", url: monidURL, icon: "/logos/mcp/monid.svg" },
];
export const defaultModel = (kind: Kind) =>
  kind === "droid" ? "claude-opus-5-5" : "openai/gpt-5-mini";
export const isInbox = (path: string) =>
  path.startsWith("people/") || path.includes("/people/");
export const contentPrefix = "factory/content/";
export const toolUrl = z.union([
  z.literal(monidURL),
  z.literal(""),
  z.url({ protocol: /^https$/ }).refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return !(url.search || url.hash || url.username || url.password);
  }),
]);
export const toolIcon = z.union([
  z.string().regex(/^\/logos\/mcp\/[a-z0-9_-]+\.(svg|png)$/),
  toolUrl.refine((v) => v.startsWith("https://")),
]);
export const operations = [
  "write",
  "ideas",
  "script",
  "edit",
  "monitor",
] as const;
const station = z.discriminatedUnion("type", [
  z.object({
    ...position,
    type: z.literal("agent"),
    kind: z.enum(kinds),
    access: z.enum(["cli", "mcp"]).optional(),
    picture: z
      .union([
        z
          .string()
          .max(65536)
          .regex(/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/),
        z.url({ protocol: /^https$/ }),
        z.string().regex(/^\/logos\/[a-zA-Z0-9_-]+\.svg$/),
      ])
      .optional(),
    profile: z
      .string()
      .regex(/^(?:[a-z0-9_-]+\/)?[a-z0-9_-]+$/)
      .optional(),
    note: z.string().max(800).optional(),
    sandbox: z
      .object({
        kind: z.literal("vercel"),
        repo: z.string().trim().min(1).max(180),
        status: z.enum(["ready", "disabled"]),
      })
      .optional(),
    operation: z.enum(operations).optional(),
    webResearch: z.boolean().optional(),
    reelMusic: z.boolean().optional(),
    reelSkill: z.literal("agustin-reels-v11").optional(),
    name,
    model: z.string().max(160),
    instructions: z.string().max(4000),
    schedule: z
      .object({
        cron: z.string().max(100),
        timezone: z.string().max(100),
        enabled: z.boolean(),
        task: z.string().max(2000).optional(),
      })
      .optional(),
    tools: z.array(
      z.object({
        name,
        url: toolUrl,
        icon: toolIcon.optional(),
        auth: z
          .string()
          .regex(/^env:MCP_[A-Z0-9_]+$/)
          .optional(),
      }),
    ),
    initials: z.string().max(3).optional(),
    below: z.boolean().optional(),
  }),
  z.object({ ...position, type: z.literal("channel"), path: channelPath }),
  z.object({
    ...position,
    type: z.enum(["note", "text"]),
    text: z.string().max(800),
    anchored: z.boolean().optional(),
  }),
  z.object({
    ...position,
    type: z.literal("doodle"),
    points: z
      .array(z.tuple([z.number(), z.number()]))
      .min(1)
      .max(10000),
  }),
]);
const edge = z.object({
  id,
  source: id,
  target: id,
  kind: z.enum(["watches", "hands off to", "pings me"]),
  filter: z.string().max(300).optional(),
});
export type Station = z.infer<typeof station>;
export type Agent = Extract<Station, { type: "agent" }>;
export type Channel = Extract<Station, { type: "channel" }>;
export type Wire = z.infer<typeof edge>;
export type Point = [number, number];
export function wireKind(a?: Station, b?: Station): Wire["kind"] | undefined {
  if (a?.type === "channel" && b?.type === "agent") return "watches";
  if (a?.type === "agent" && b?.type === "channel")
    return isInbox(b.path) ? "pings me" : "hands off to";
}
// A channel can appear in multiple places. Each agent still gets one
// subscription or delivery per Board path, regardless of the box it uses.
function wireKey(nodes: Map<string, Station>, source: string, target: string) {
  const from = nodes.get(source);
  const to = nodes.get(target);
  return from?.type === "channel"
    ? "in:" + target + ":" + from.path
    : "out:" + source + ":" + (to?.type === "channel" ? to.path : target);
}
export const factorySchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/),
    name,
    revision: z.number().int().nonnegative(),
    comments: z
      .array(
        z.object({
          ...position,
          nodeId: id.optional(),
          text: z.string().trim().min(1).max(800),
          status: z.enum(["picked up", "done", "rejected", "retry"]).optional(),
        }),
      )
      .max(500)
      .optional(),
    nodes: z.array(station).max(500),
    edges: z.array(edge).max(1500),
  })
  .refine((f) => {
    const nodes = new Map(f.nodes.map((n) => [n.id, n]));
    return (
      new Set([...nodes.keys(), ...f.edges.map((e) => e.id)]).size ===
        f.nodes.length + f.edges.length &&
      new Set(f.edges.map((e) => wireKey(nodes, e.source, e.target))).size ===
        f.edges.length &&
      f.edges.every(
        (e) => wireKind(nodes.get(e.source), nodes.get(e.target)) === e.kind,
      )
    );
  }, "Check for duplicate routes, IDs or invalid connections");
export type Factory = z.infer<typeof factorySchema>;
export const newId = () => crypto.randomUUID();
export const displayName = (n: Station) =>
  n.type === "agent"
    ? n.name
    : n.type === "channel"
      ? isInbox(n.path)
        ? n.path.slice(n.path.indexOf("people/"))
        : n.path.split("/").at(-1)!
      : n.type;
export function makeAgent(
  id: string,
  name: string,
  kind: Kind,
  x: number,
  y: number,
  model = "",
  tools: string[] = [],
): Agent {
  return {
    id,
    type: "agent",
    kind,
    name,
    x,
    y,
    model:
      model ||
      (kind === "person" || isPersonal(kind) ? "" : defaultModel(kind)),
    instructions: "",
    tools: tools.map(
      (name) => sources.find((t) => t.name === name) ?? { name, url: "" },
    ),
  };
}
export function connect(
  f: Factory,
  source: string,
  target: string,
  id: string = newId(),
): Factory {
  const nodes = new Map(f.nodes.map((n) => [n.id, n]));
  const kind = wireKind(nodes.get(source), nodes.get(target));
  const key = wireKey(nodes, source, target);
  if (!kind || f.edges.some((e) => wireKey(nodes, e.source, e.target) === key))
    return f;
  return { ...f, edges: [...f.edges, { source, target, id, kind }] };
}
export function remove(f: Factory, id: string): Factory {
  return {
    ...f,
    nodes: f.nodes.filter((n) => n.id !== id),
    edges: f.edges.filter((e) => ![e.id, e.source, e.target].includes(id)),
  };
}
export function emptyFactory(name: string): Factory {
  return { name, id: slug(name), nodes: [], edges: [], revision: 0 };
}
