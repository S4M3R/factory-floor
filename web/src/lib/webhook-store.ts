import {
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
  readdir,
} from "node:fs/promises";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { join } from "node:path";
import { homedir } from "node:os";

export type Hook = {
  url: string;
  key: string;
  cursor: string;
  version: string;
};
const namespace =
  "factory-floor:" + (process.env.VERCEL_ENV || "development") + ":hooks";
const service =
  process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const token =
  process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
const local = !process.env.VERCEL && !service;
export const canStore = local || !!(service?.startsWith("https://") && token);
const dir = () =>
  process.env.FACTORY_WEBHOOK_DIR ??
  join(
    homedir(),
    ".factory-floor",
    "hooks",
    createHash("sha256").update(process.cwd()).digest("hex"),
  );

async function redis(...command: string[]) {
  if (!service || !canStore) throw Error("Missing private storage");
  const response = await fetch(service, {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(4000),
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
  });
  if (!response.ok) throw Error("Storage unavailable");
  const { result, error } = await response.json();
  if (error) throw Error("Storage unavailable");
  return result;
}
// Encrypt cloud records before they leave the function. Bind the ciphertext to
// the agent and environment. Rotating the storage token requires re-entry.
function key() {
  return createHash("sha256")
    .update("factory-hooks:" + token)
    .digest();
}
export async function putHook(id: string, hook: Hook) {
  const value = JSON.stringify(hook);
  if (local) {
    await mkdir(dir(), { recursive: true, mode: 0o700 });
    const temp = join(dir(), crypto.randomUUID());
    await writeFile(temp, value, { mode: 0o600, flag: "wx" });
    await rename(temp, join(dir(), id));
    return;
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(namespace + id));
  const data = Buffer.concat([
    iv,
    cipher.update(value),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  await redis("HSET", namespace, id, data.toString("base64"));
}
export async function getHook(id: string): Promise<Hook | undefined> {
  if (local) {
    try {
      return JSON.parse(await readFile(join(dir(), id), "utf8"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      throw e;
    }
  }
  const value = await redis("HGET", namespace, id);
  if (!value) return;
  const bytes = Buffer.from(value, "base64");
  const cipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(namespace + id));
  cipher.setAuthTag(bytes.subarray(-16));
  return JSON.parse(
    Buffer.concat([
      cipher.update(bytes.subarray(12, -16)),
      cipher.final(),
    ]).toString(),
  );
}
export async function deleteHook(id: string) {
  if (local) await rm(join(dir(), id), { force: true });
  else if (canStore) await redis("HDEL", namespace, id);
}
export async function hookIds(): Promise<string[]> {
  if (!canStore) return [];
  if (local)
    return (
      await readdir(/* turbopackIgnore: true */ dir()).catch(() => [])
    ).filter((s) => s.includes(":"));
  return redis("HKEYS", namespace);
}
// Separate progress from the secret so an old queue tick cannot restore a removed URL.
export async function progress(
  version: string,
  cursor?: string,
): Promise<string | undefined> {
  if (local) {
    const file = join(dir(), version + ".cursor");
    if (cursor !== undefined) await writeFile(file, cursor, { mode: 0o600 });
    return readFile(file, "utf8").catch(() => undefined);
  }
  const key = namespace + ":" + version;
  if (cursor === undefined) return redis("GET", key);
  await redis("SET", key, cursor, "EX", "2678400");
}
const held = new Set<string>();
export async function withLock(version: string, run: () => Promise<void>) {
  const lock = namespace + ":lock:" + version;
  const owner = crypto.randomUUID();
  if (local) {
    if (held.has(lock)) return;
    held.add(lock);
  } else if (!(await redis("SET", lock, owner, "NX", "EX", "120"))) return;
  try {
    await run();
  } finally {
    if (local) held.delete(lock);
    else
      await redis(
        "EVAL",
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0",
        "1",
        lock,
        owner,
      );
  }
}

// Inbound MCP credentials are unrelated to outbound webhook secrets.
// Only a SHA-256 digest is retained. Replacing one revokes the previous key.
const digest = (key: string) => createHash("sha256").update(key).digest("hex");
const accessKey = (id: string) => "mcp-" + digest(id);
export async function issueAccess(id: string) {
  const key = randomBytes(32).toString("base64url");
  const file = accessKey(id);
  if (local) {
    await mkdir(dir(), { recursive: true, mode: 0o700 });
    await writeFile(join(dir(), file), digest(key), { mode: 0o600 });
  } else await redis("SET", namespace + ":" + file, digest(key));
  return key;
}
export async function checkAccess(id: string, key?: string) {
  const file = accessKey(id);
  const stored = local
    ? await readFile(join(dir(), file), "utf8").catch(() => undefined)
    : await redis("GET", namespace + ":" + file);
  return !!stored && (key === undefined || stored === digest(key));
}
export async function revokeAccess(id: string) {
  const file = accessKey(id);
  if (local) await rm(join(dir(), file), { force: true });
  else if (canStore) await redis("DEL", namespace + ":" + file);
}
