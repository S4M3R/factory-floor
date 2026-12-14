import { createContext, useContext } from "react";
import { factorySchema, type Factory } from "./factory";
import { content } from "./content";

export const Guest = createContext(false);
export function useGuest() {
  return useContext(Guest);
}
const key = "factory-floor:drawings:v1";
export function guestFactories(): Factory[] {
  const raw = sessionStorage.getItem(key);
  if (raw) return factorySchema.array().min(1).parse(JSON.parse(raw));
  const start = content();
  for (const n of start.nodes) {
    if (n.type === "note" && n.id === "plan")
      n.text = "Open #ideas → New task\nApprove it, then check #approved";
  }
  return [{ ...start, revision: 1 }];
}
export async function saveDrawing(f: Factory, guest: boolean) {
  if (guest) {
    const list = guestFactories();
    const next = factorySchema.parse({ ...f, revision: f.revision + 1 });
    if ((list.find((x) => x.id === f.id)?.revision ?? 0) !== f.revision)
      throw Error("This name already exists. Choose another factory name.");
    sessionStorage.setItem(
      key,
      JSON.stringify([...list.filter((x) => x.id !== f.id), next]),
    );
    return next;
  }
  const res = await fetch("/api/factories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(f),
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data as Factory;
}
