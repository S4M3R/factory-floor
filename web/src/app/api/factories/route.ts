import { Conflict, factories, offline, save, team } from "@/lib/board";
import { factorySchema } from "@/lib/factory";
export async function GET() {
  try {
    return Response.json({ factories: await factories(team), offline });
  } catch {
    return Response.json(
      { error: "Cannot read Board configs. Check your Vercel link and login." },
      { status: 503 },
    );
  }
}
export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return new Response(null, { status: 415 });
  const result = factorySchema.safeParse(await req.json().catch(() => null));
  if (!result.success)
    return Response.json(
      { error: "Invalid factory. Check the names, URLs and connections." },
      { status: 400 },
    );
  try {
    return Response.json(await save(team, result.data));
  } catch (e) {
    return e instanceof Conflict
      ? Response.json(
          { error: "A newer revision exists on Board. Reload to open it." },
          { status: 409 },
        )
      : Response.json(
          {
            error:
              "Board could not save this revision. Retry after checking access.",
          },
          { status: 503 },
        );
  }
}
