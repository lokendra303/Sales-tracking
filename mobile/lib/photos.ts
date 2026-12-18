import { Platform } from "react-native";

type FileSystem = typeof import("expo-file-system");

const MAX_EDGE = 1280;
const JPEG_QUALITY = 0.62;
const SKIP_UNDER_BYTES = 380 * 1024;

async function loadFs() {
  try {
    return await import("expo-file-system");
  } catch {
    return null;
  }
}

/** Shrink a camera photo to a JPEG before it is stored or uploaded. A photo is not an SVG. */
export async function compressPhoto(uri: string) {
  if (!uri || uri.startsWith("data:")) return uri;
  try {
    const fs = await loadFs();
    if (fs && !uri.startsWith("blob:")) {
      const file = new fs.File(uri);
      if (file.exists && file.size > 0 && file.size <= SKIP_UNDER_BYTES) return uri;
    }
    const { ImageManipulator, SaveFormat } = await import("expo-image-manipulator");
    const source = await ImageManipulator.manipulate(uri).renderAsync();
    const longest = Math.max(source.width, source.height);
    const scale = longest > MAX_EDGE ? MAX_EDGE / longest : 1;
    const rendered =
      scale < 1
        ? await ImageManipulator.manipulate(source)
            .resize({
              width: Math.max(1, Math.round(source.width * scale)),
              height: Math.max(1, Math.round(source.height * scale)),
            })
            .renderAsync()
        : source;
    const saved = await rendered.saveAsync({ compress: JPEG_QUALITY, format: SaveFormat.JPEG });
    return saved.uri;
  } catch {
    return uri;
  }
}

export async function keepPhoto(uri: string, name: string) {
  const slim = await compressPhoto(uri);
  if (Platform.OS === "web" || slim.startsWith("blob:") || slim.startsWith("data:")) return slim;
  try {
    const fs = await loadFs();
    if (!fs) return slim;
    const dir = new fs.Directory(fs.Paths.document, "salestrack-offline", "photos");
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const dest = new fs.File(dir, name.endsWith(".jpg") ? name : `${name}.jpg`);
    await new fs.File(slim).copy(dest, { overwrite: true });
    return dest.uri;
  } catch {
    return slim;
  }
}

export async function dropPhoto(uri?: string) {
  if (!uri || uri.startsWith("blob:") || uri.startsWith("data:")) return;
  if (!uri.includes("salestrack-offline")) return;
  try {
    const fs = await loadFs();
    if (!fs) return;
    const file = new fs.File(uri);
    if (file.exists) file.delete();
  } catch {
    // The upload already succeeded.
  }
}
