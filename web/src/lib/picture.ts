export async function picture(file: File) {
  const source = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 192;
  const side = Math.min(source.width, source.height);
  canvas
    .getContext("2d")!
    .drawImage(
      source,
      (source.width - side) / 2,
      (source.height - side) / 2,
      side,
      side,
      0,
      0,
      192,
      192,
    );
  source.close();
  const url = canvas.toDataURL("image/webp", 0.82);
  if (url.length > 65536 || !url.startsWith("data:image/webp;")) throw Error();
  return url;
}
