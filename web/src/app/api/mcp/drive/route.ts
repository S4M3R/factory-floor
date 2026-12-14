import { startAuthorization } from "@vercel/connect";
import { driveAccess, driveConnector } from "@/lib/drive";

export async function GET() {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (
    !host ||
    !driveConnector ||
    process.env.VERCEL_ENV !== "production" ||
    !process.env.FACTORY_PASSWORD
  )
    return new Response(
      "Configure Google Drive in the production editor first.",
      { status: 503 },
    );
  try {
    const { url } = await startAuthorization(driveConnector, driveAccess, {
      callbackUrl: "https://" + host + "/",
    });
    return Response.redirect(url, 303);
  } catch {
    return new Response("Check the project's Google connector attachment.", {
      status: 503,
    });
  }
}
