import { isPersonal } from "./factory";
import { archived } from "@/lib/archive";
import type { Board } from "@vercel/board";
import { lookup } from "node:dns/promises";
import { request as https } from "node:https";
import { request as http } from "node:http";
import ipaddr from "ipaddr.js";
import { latest } from "./board";
import { routes } from "./personal";
import { matches } from "./pipeline";
import {
  getHook,
  hookIds,
  withLock,
  progress,
  type Hook,
} from "./webhook-store";

type Notice = { id: string; channel: string; title: string };
export async function destination(value: string) {
  const url = new URL(value);
  const loopback =
    !process.env.VERCEL &&
    process.env.FACTORY_LOCAL === "1" &&
    url.hostname === "127.0.0.1" &&
    url.protocol === "http:" &&
    Number(url.port) > 1024;
  if (
    url.username ||
    url.password ||
    url.hash ||
    (!loopback && (url.protocol !== "https:" || url.port))
  )
    throw Error("Invalid destination");
  const { address, family } = await lookup(
    url.hostname.replace(/^\[|\]$/g, ""),
  );
  if (!loopback && ipaddr.process(address).range() !== "unicast")
    throw Error("Private address");
  return { url, address, family, loopback };
}

export async function deliver(hook: Hook, body: Notice) {
  const { url, address, family, loopback } = await destination(hook.url);
  // Pin the checked address and reject redirects. Never log the request or return response text.
  return new Promise<void>((resolve, reject) => {
    const send = loopback ? http : https;
    const req = send(
      url,
      {
        method: "POST",
        agent: false,
        family,
        lookup: (_, opts, cb) => cb(null, address, family),
        signal: AbortSignal.timeout(6000),
        headers: {
          "Content-Type": "application/json",
          ...(hook.key ? { Authorization: "Bearer " + hook.key } : {}),
        },
      },
      (res) => {
        res.destroy();
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300)
          resolve();
        else reject(Error("Webhook refused"));
      },
    );
    req.on("error", () => reject(Error("Webhook unavailable")));
    req.end(JSON.stringify(body));
  });
}

export async function wakePersonal(b: Board) {
  const ids = await hookIds();
  const factories = new Set(ids.map((id) => id.split(":")[0]));
  await Promise.all(
    [...factories].map(async (factory) => {
      const f = await latest(b, factory);
      if (!f) return;
      await Promise.all(
        f.nodes.map(async (a) => {
          const id = f.id + ":" + a.id;
          if (a.type !== "agent" || !isPersonal(a.kind) || !ids.includes(id))
            return;
          const inputs = routes(f, a, true);
          const hook = await getHook(id);
          if (!hook) return;
          await withLock(hook.version, async () => {
            const after = (await progress(hook.version)) || hook.cursor;
            const page = await b.poll(
              { channel: "factory/", after },
              AbortSignal.timeout(5000),
            );
            let sent = 0;
            for (const ev of page.events) {
              const m = ev.message;
              if (
                ev.type !== "task.created" ||
                !m ||
                m.deleted ||
                archived(m) ||
                !inputs.some(
                  (c) => c.path === m.channel && matches(c.filter, m),
                )
              )
                continue;
              if ((await getHook(id))?.version !== hook.version) return;
              await deliver(hook, {
                id: m.id,
                channel: m.channel,
                title: m.text.split("\n")[0].replace(/^#+\s*/, ""),
              });
              await progress(hook.version, ev.cursor);
              if (++sent >= 5) return;
            }
            if (page.cursor !== after)
              await progress(hook.version, page.cursor);
          });
        }),
      );
    }),
  );
}
