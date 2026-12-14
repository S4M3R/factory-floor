// Factory Floor has one private editor identity. Never derive this subject
// or connector from a Board message or a client-supplied URL.
export const connector = "zernio/factory-floor-zernio";
export const principal = {
  subject: { type: "user", id: "factory-floor-owner" },
} as const;
