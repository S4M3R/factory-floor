import { defineChannel, POST } from "eve/channels";

export default defineChannel({
  routes: [
    POST("/eve/v1/floor/work", async (req, { from }) => {
      if (
        !process.env.CRON_SECRET ||
        req.headers.get("x-floor-secret") !== process.env.CRON_SECRET
      )
        return new Response(null, { status: 403 });
      const { model, prompt, agent } = await req.json();
      const source = from(crypto.randomUUID());
      const delivery = await source.send(prompt, {
        auth: {
          authenticator: "factory-floor",
          principalId: agent,
          principalType: "service",
          attributes: { model },
        },
      });
      try {
        const result = await delivery.result();
        if (result.status !== "completed")
          return Response.json(
            { error: result.error?.message || result.status },
            { status: 502 },
          );
        return Response.json({ text: result.reply });
      } finally {
        await source.end({ reason: "Board task finished" }).catch(() => {});
      }
    }),
  ],
});
