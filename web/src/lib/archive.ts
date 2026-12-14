// Reset only the production editor and its workers. Board history (including
// linked Linear issues) stays intact and can be recovered by removing the cutoff.
export function archived(
  message: { channel: string; createdAt: string },
  environment = process.env.VERCEL_ENV,
  before = process.env.FACTORY_RESET_BEFORE,
) {
  return (
    environment === "production" &&
    !!before &&
    message.channel.startsWith("factory/") &&
    Date.parse(message.createdAt) < Date.parse(before)
  );
}
