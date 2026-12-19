import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { db } from "../db";
import { workbenchFiles as files } from "../db/schema";
import { pickPreviewAsset, type Room } from "./workbench";

const MAX_CACHE = 128;
const thumbCache = new Map<string, string>();

function remember(hash: string, dataUrl: string) {
  if (thumbCache.size >= MAX_CACHE) {
    const oldest = thumbCache.keys().next().value;
    if (oldest) thumbCache.delete(oldest);
  }
  thumbCache.set(hash, dataUrl);
}

/**
 * Build small inline WebP thumbnails (keyed by asset SHA-256 hash) for each
 * playlist's primary preview image. Runs strictly on the server after the
 * caller has already verified workspace access via `runWorkspace("open")`.
 */
export async function loadPreviewThumbs(room: Room): Promise<Record<string, string>> {
  const thumbs: Record<string, string> = {};
  for (const playlist of room.playlists) {
    const asset = pickPreviewAsset(playlist.assets);
    if (!asset) continue;
    const cached = thumbCache.get(asset.hash);
    if (cached) {
      thumbs[asset.hash] = cached;
      continue;
    }
    const row = db
      .select({ bytes: files.bytes })
      .from(files)
      .where(and(eq(files.playlistId, playlist.id), eq(files.id, asset.id)))
      .get();
    if (!row || row.bytes.length !== asset.size) continue;
    const digest = createHash("sha256").update(row.bytes).digest("hex");
    if (digest !== asset.hash) continue;
    try {
      const webp = await sharp(row.bytes, { limitInputPixels: 16000000, failOn: "warning" })
        .resize({ width: 640, height: 400, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
      const dataUrl = `data:image/webp;base64,${webp.toString("base64")}`;
      remember(asset.hash, dataUrl);
      thumbs[asset.hash] = dataUrl;
    } catch {
      // Skip undecodable images safely; the card falls back to the empty state.
    }
  }
  return thumbs;
}
