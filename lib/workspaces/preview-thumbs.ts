import { pickPreviewAsset, type Room } from "./workbench";

export type PreviewThumbTarget = {
  hash: string;
  src: string;
};

/** Select deduplicated primary preview images that are neither loaded nor already in flight. */
export function missingPreviewTargets(
  room: Room,
  thumbs: Record<string, string>,
  inFlight: ReadonlySet<string>,
): PreviewThumbTarget[] {
  const seen = new Set<string>();
  const targets: PreviewThumbTarget[] = [];
  for (const playlist of room.playlists) {
    const asset = pickPreviewAsset(playlist.assets);
    if (!asset || thumbs[asset.hash] || inFlight.has(asset.hash) || seen.has(asset.hash)) continue;
    seen.add(asset.hash);
    const src = "/api/workspaces/files?" + new URLSearchParams({
      workspaceId: String(playlist.workspaceId),
      playlistId: String(playlist.id),
      version: String(playlist.version),
      hash: playlist.hash,
      fileId: asset.id,
      preview: "1",
    });
    targets.push({ hash: asset.hash, src });
  }
  return targets;
}

export type ThumbLoaderOptions = {
  fetchThumb: (src: string, signal: AbortSignal) => Promise<string>;
  getRoom: () => Room;
  getThumbs: () => Record<string, string>;
  onLoaded: (hash: string, dataUrl: string, nextThumbs: Record<string, string>) => void;
};

/**
 * Coordinate client-side preview thumbnail backfills independently per hash so
 * writing one loaded thumbnail never cancels other in-flight requests.
 */
export function createThumbLoader(options: ThumbLoaderOptions) {
  let mounted = true;
  const inFlight = new Map<string, AbortController>();
  const keyFor = (workspaceId: number, hash: string) => `${workspaceId}:${hash}`;

  function isStillNeeded(workspaceId: number, hash: string): boolean {
    const current = options.getRoom();
    if (current.id !== workspaceId) return false;
    return current.playlists.some(playlist => pickPreviewAsset(playlist.assets)?.hash === hash);
  }

  function sync(room: Room, thumbs: Record<string, string>) {
    if (!mounted) return;
    const workspaceId = room.id;
    const activeKeys = new Set<string>();
    for (const playlist of room.playlists) {
      const asset = pickPreviewAsset(playlist.assets);
      if (asset) activeKeys.add(keyFor(workspaceId, asset.hash));
    }

    // Abort and drop requests belonging to other workspaces or replaced/removed previews.
    for (const [key, controller] of inFlight) {
      if (!activeKeys.has(key)) {
        controller.abort();
        inFlight.delete(key);
      }
    }

    const activeHashes = new Set<string>();
    const prefix = `${workspaceId}:`;
    for (const key of inFlight.keys()) {
      if (key.startsWith(prefix)) activeHashes.add(key.slice(prefix.length));
    }

    const missing = missingPreviewTargets(room, thumbs, activeHashes);
    for (const { hash, src } of missing) {
      const key = keyFor(workspaceId, hash);
      const controller = new AbortController();
      inFlight.set(key, controller);
      options.fetchThumb(src, controller.signal).then(dataUrl => {
        if (!mounted || controller.signal.aborted) return;
        if (!isStillNeeded(workspaceId, hash)) return;
        const currentThumbs = options.getThumbs();
        if (currentThumbs[hash]) return;
        const nextThumbs = { ...currentThumbs, [hash]: dataUrl };
        options.onLoaded(hash, dataUrl, nextThumbs);
      }).catch(() => {
        // Ignore transient failures or aborts; the user can still open the full image in the modal.
      }).finally(() => {
        if (inFlight.get(key) === controller) inFlight.delete(key);
      });
    }
  }

  function mount() {
    mounted = true;
  }

  function dispose() {
    mounted = false;
    for (const controller of inFlight.values()) controller.abort();
    inFlight.clear();
  }

  return {
    sync,
    mount,
    dispose,
    inFlightCount: () => inFlight.size,
  };
}
