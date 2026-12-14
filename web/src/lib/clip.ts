// Never pass a token to a host supplied by an issue or follow an arbitrary link.
export function findClip(texts: string[]) {
  let drive: { kind: "drive"; id: string; url: string } | undefined;
  for (const text of texts) {
    for (const [raw] of text.matchAll(
      /https:\/\/(?:drive\.google\.com|uploads\.linear\.app)\/[^\s<>"'\])]+/gi,
    )) {
      const u = URL.parse(raw.replace(/[.,;]+$/, "").replaceAll("&amp;", "&"));
      if (!u || u.pathname === "/") continue;
      if (u.origin === "https://uploads.linear.app") {
        if (/\.(?:jpe?g|png|webp|gif|pdf)$/i.test(u.pathname)) continue;
        // Strip temporary upload signatures. We fetch with the app's token.
        return { kind: "linear" as const, url: u.origin + u.pathname };
      }
      if (u.origin !== "https://drive.google.com") continue;
      const path =
        /^\/(?:drive\/(?:u\/\d+\/)?folders|file\/(?:u\/\d+\/)?d)\/([\w-]+)(?:\/|$)/.exec(
          u.pathname,
        );
      const id =
        path?.[1] ??
        (["/open", "/uc"].includes(u.pathname)
          ? u.searchParams.get("id")
          : null);
      if (!id || !/^[\w-]+$/.test(id)) continue;
      drive ??= { kind: "drive", id, url: u.href };
    }
  }
  return drive;
}
