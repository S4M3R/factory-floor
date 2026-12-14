import { startAuthorization } from "@vercel/connect";
import { connector, principal } from "@/lib/zernio-auth";

export async function GET() {
  const host =
    process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : process.env.VERCEL_URL;
  if (!host)
    return new Response("Connect Zernio in the deployed editor.", {
      status: 400,
    });
  try {
    const { url } = await startAuthorization(connector, principal, {
      callbackUrl: "https://" + host + "/",
    });
    return Response.redirect(url, 303);
  } catch {
    return new Response(
      "Zernio sign-in is unavailable. Check this project's Vercel Connect attachment.",
      { status: 503 },
    );
  }
}
