import { latest, team } from "@/lib/board";
import { isPersonal } from "@/lib/factory";

// Board's avatar renderer must be able to read the picture without editor credentials.
export async function GET(
  _: Request,
  { params }: { params: Promise<{ factory: string; agent: string }> },
) {
  const { factory, agent } = await params;
  if (/^[a-z0-9][a-z0-9_-]{0,47}$/.test(factory)) {
    const f = await latest(team, factory);
    const n = f?.nodes.find((n) => n.id === agent);
    if (
      n?.type === "agent" &&
      isPersonal(n.kind) &&
      n.picture?.startsWith("data:image/webp;base64,")
    ) {
      const bytes = Buffer.from(n.picture.split(",")[1], "base64");
      return new Response(bytes, {
        headers: {
          "Content-Type": "image/webp",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public, max-age=60",
        },
      });
    }
  }
  return new Response(null, { status: 404 });
}
