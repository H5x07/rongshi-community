import sharp from "sharp";
import { isUtf8 } from "node:buffer";
import { kinds, limit } from "./options";

export async function validAsset(name: string, kind: string, mime: string, bytes: Buffer) {
  if (!bytes.length || bytes.length > limit || !Object.hasOwn(kinds, kind) ||
      !/^[\p{L}\p{N}_-][\p{L}\p{N}_ ()-]{0,79}\.(png|jpe?g|webp|txt|lrc)$/iu.test(name) ||
      /^(con|prn|aux|nul|com\d|lpt\d) *\./i.test(name)) return false;
  const ext = name.split(".").pop()!.toLowerCase();
  if (kind !== "image") {
    return (ext === "txt" || (ext === "lrc" && kind === "lyrics")) &&
      mime === "text/plain" && bytes.length <= 256 * 1024 && isUtf8(bytes) &&
      !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(bytes.toString());
  }
  const format = ext === "jpg" ? "jpeg" : ext;
  if (!["png", "jpeg", "webp"].includes(format) || mime !== `image/${format}`) return false;
  if (format === "png" && bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return false;
  if (format === "jpeg" && bytes.subarray(0, 3).toString("hex") !== "ffd8ff") return false;
  if (format === "webp" && (bytes.toString("latin1", 0, 4) !== "RIFF" || bytes.toString("latin1", 8, 12) !== "WEBP")) return false;
  try {
    const image = sharp(bytes, { limitInputPixels: 16000000, failOn: "warning" });
    const info = await image.metadata();
    if (info.format !== format || (info.pages ?? 1) !== 1) return false;
    await image.raw().toBuffer();
    return true;
  } catch { return false; }
}
