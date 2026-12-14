import { defineAgent, defineDynamic } from "eve";

export default defineAgent({
  model: defineDynamic((ctx) => {
    const selected = ctx.session.auth.initiator?.attributes.model;
    return typeof selected === "string" ? selected : "openai/gpt-5-mini";
  }),
});
