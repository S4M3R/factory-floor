import { getToken } from "@vercel/connect";
import { principal } from "./zernio-auth";

export const driveConnector = process.env.FACTORY_GOOGLE_CONNECTOR?.trim();
export const droidDrive = process.env.FACTORY_DROID_DRIVE === "1";
export const driveAccess = {
  ...principal,
  scopes: ["https://www.googleapis.com/auth/drive.readonly"],
};

export async function driveVideo(id: string, signal: AbortSignal) {
  if (!driveConnector)
    throw Error(
      "Google Drive is not connected. The clip link is on the footage task.",
    );
  const token = await getToken(driveConnector, driveAccess).catch(() => {
    throw Error("Authorize read-only Google Drive in the footage panel.");
  });
  const read = async (path: string) => {
    const response = await fetch(
      "https://www.googleapis.com/drive/v3/files" + path,
      {
        headers: { Authorization: "Bearer " + token },
        signal,
        cache: "no-store",
      },
    );
    if (!response.ok)
      throw Error(
        "Cannot read Drive clip (" +
          response.status +
          "). Check the link and account access.",
      );
    return response;
  };
  const info = await (
    await read("/" + id + "?supportsAllDrives=true&fields=mimeType")
  ).json();
  if (info.mimeType === "application/vnd.google-apps.folder") {
    const query = new URLSearchParams({
      q:
        "'" +
        id +
        "' in parents and trashed=false and mimeType contains 'video/'",
      orderBy: "modifiedTime desc",
      pageSize: "1",
      fields: "files(id)",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    const page = await (await read("?" + query)).json();
    id = page.files?.[0]?.id;
    if (!id)
      throw Error("No video in this Drive folder. Link the video directly.");
  } else if (!info.mimeType?.startsWith("video/"))
    throw Error("Link a Drive video or a folder containing one.");
  return read("/" + id + "?alt=media&supportsAllDrives=true");
}
