import { NextRequest, NextResponse } from "next/server";

// Hosted requests act as the project. Keep the editor private even on a public deployment.
export function proxy(req: NextRequest) {
  if (req.method === "POST" && req.nextUrl.pathname === "/api/visitor-script")
    return NextResponse.next();
  if (req.nextUrl.pathname === "/api/schedule") return NextResponse.next();
  if (req.nextUrl.pathname === "/api/worker") return NextResponse.next();
  // Connect verifies the webhook. Board pulls wake events using project OIDC.
  if (
    req.method === "POST" &&
    ["/api/board/wake", "/api/board/webhooks/linear"].includes(
      req.nextUrl.pathname,
    )
  )
    return NextResponse.next();
  // A public visit opens an isolated drawing. Deep links and the owner
  // entrance still challenge for credentials, as do all editor APIs.
  if (
    req.nextUrl.pathname === "/" &&
    ["GET", "HEAD"].includes(req.method) &&
    !req.headers.has("authorization") &&
    !["owner", "task", "review"].some((k) => req.nextUrl.searchParams.has(k)) &&
    process.env.VERCEL
  ) {
    const response = NextResponse.rewrite(new URL("/demo", req.url));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  const password = process.env.FACTORY_PASSWORD;
  if (req.nextUrl.pathname === "/demo") {
    const owner =
      password &&
      req.headers.get("authorization") ===
        `Basic ${Buffer.from("factory:" + password).toString("base64")}`;
    const response = owner
      ? NextResponse.redirect(new URL("/?owner=1", req.url))
      : NextResponse.next();
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  if (
    !password &&
    (!process.env.VERCEL || process.env.VERCEL_ENV === "preview")
  )
    return NextResponse.next();
  if (!password)
    return new Response("Set FACTORY_PASSWORD to enable the hosted editor.", {
      status: 503,
    });
  if (
    req.headers.get("authorization") ===
    `Basic ${Buffer.from("factory:" + password).toString("base64")}`
  )
    return NextResponse.next();
  return new Response("Sign in to Factory Floor", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Factory Floor"' },
  });
}
export const config = { matcher: ["/", "/demo", "/api/:path*"] };
