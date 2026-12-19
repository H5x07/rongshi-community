import assert from "node:assert/strict";
import { createThumbLoader } from "./preview-thumbs";
import { dashboard, type Asset, type Room } from "./workbench";

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function makeAsset(id: string, hash: string, name = "preview.png"): Asset {
  return {
    id,
    hash,
    name,
    kind: "image",
    mime: "image/png",
    size: 10,
    trackId: null,
    createdAt: "2026-12-19T00:00:00.000Z",
    uploadedBy: "alice",
  } as unknown as Asset;
}

function makeRoom(id: number, entries: Array<{ playlistId: number; hash: string; fileId: string }>): Room {
  return {
    id,
    name: `ws-${id}`,
    owner: "alice",
    ownerId: 1,
    role: "owner",
    people: [],
    playlists: entries.map(entry => ({
      id: entry.playlistId,
      workspaceId: id,
      name: `pl-${entry.playlistId}`,
      version: 1,
      hash: `pl-hash-${entry.playlistId}`,
      tracks: [],
      assets: [makeAsset(entry.fileId, entry.hash)],
      approval: null,
      packaged: null,
      fields: {
        author: "alice",
        layout: "grid",
        status: "making",
        orderNo: "",
        customer: "",
        notes: "",
        due: "",
      },
    })),
  } as unknown as Room;
}

function harness(initialRoom: Room) {
  let room = initialRoom;
  let thumbs: Record<string, string> = {};
  const requests: Array<{ src: string; fileId: string; signal: AbortSignal; d: Deferred<string> }> = [];
  const posted: Array<ReturnType<typeof dashboard>> = [];

  const loader = createThumbLoader({
    fetchThumb: (src, signal) => {
      const fileId = new URL(src, "http://local").searchParams.get("fileId") ?? "";
      const d = deferred<string>();
      requests.push({ src, fileId, signal, d });
      return d.promise;
    },
    getRoom: () => room,
    getThumbs: () => thumbs,
    onLoaded: (_hash, _dataUrl, nextThumbs) => {
      thumbs = nextThumbs;
      posted.push(dashboard(room, nextThumbs));
      // Simulate React re-rendering and re-running the [room, thumbs] effect.
      loader.sync(room, thumbs);
    },
  });

  return {
    loader,
    requests,
    posted,
    getRoom: () => room,
    setRoom: (next: Room) => { room = next; },
    getThumbs: () => thumbs,
  };
}

async function testStaggeredCompletionWithRerender() {
  const room = makeRoom(1, [
    { playlistId: 10, hash: "hash-a", fileId: "file-a" },
    { playlistId: 11, hash: "hash-b", fileId: "file-b" },
  ]);
  const h = harness(room);
  h.loader.mount();
  h.loader.sync(room, h.getThumbs());

  assert.equal(h.requests.length, 2, "should start both A and B");
  assert.equal(h.loader.inFlightCount(), 2);

  // A completes first; onLoaded re-runs sync (simulating React re-render).
  h.requests[0].d.resolve("data:image/webp;base64,AAA");
  await flush();

  assert.equal(h.getThumbs()["hash-a"], "data:image/webp;base64,AAA");
  assert.equal(h.getThumbs()["hash-b"], undefined);
  assert.equal(h.requests[1].signal.aborted, false, "B must not be aborted when A completes");
  assert.equal(h.requests.length, 2, "B must not be requested a second time");
  assert.equal(h.loader.inFlightCount(), 1);

  // B completes afterwards and must still be applied.
  h.requests[1].d.resolve("data:image/webp;base64,BBB");
  await flush();

  assert.deepEqual(h.getThumbs(), {
    "hash-a": "data:image/webp;base64,AAA",
    "hash-b": "data:image/webp;base64,BBB",
  });
  assert.equal(h.requests.length, 2, "each hash should be requested exactly once");
  assert.equal(h.loader.inFlightCount(), 0);
  const lastPost = h.posted.at(-1)!;
  assert.equal(lastPost.orders[0].preview?.src, "data:image/webp;base64,AAA");
  assert.equal(lastPost.orders[1].preview?.src, "data:image/webp;base64,BBB");
}

async function testDuplicateHashInSameBatch() {
  const room = makeRoom(1, [
    { playlistId: 10, hash: "shared-hash", fileId: "file-1" },
    { playlistId: 11, hash: "shared-hash", fileId: "file-2" },
  ]);
  const h = harness(room);
  h.loader.mount();
  h.loader.sync(room, h.getThumbs());

  assert.equal(h.requests.length, 1, "duplicate hash in the same batch should fetch once");
  h.requests[0].d.resolve("data:image/webp;base64,SHARED");
  await flush();
  assert.equal(h.getThumbs()["shared-hash"], "data:image/webp;base64,SHARED");
  assert.equal(h.loader.inFlightCount(), 0);
}

async function testWorkspaceSwitchDropsStaleResult() {
  const room1 = makeRoom(1, [{ playlistId: 10, hash: "hash-a", fileId: "file-a" }]);
  const h = harness(room1);
  h.loader.mount();
  h.loader.sync(room1, h.getThumbs());

  // Switch to workspace 2 with a different hash.
  const room2 = makeRoom(2, [{ playlistId: 20, hash: "hash-c", fileId: "file-c" }]);
  h.setRoom(room2);
  h.loader.sync(room2, h.getThumbs());

  assert.equal(h.requests[0].signal.aborted, true, "stale workspace request should be aborted");
  // Even if fetch ignores AbortSignal and resolves anyway, it must be discarded.
  h.requests[0].d.resolve("data:image/webp;base64,STALE");
  await flush();
  assert.equal(h.getThumbs()["hash-a"], undefined);

  h.requests[1].d.resolve("data:image/webp;base64,CCC");
  await flush();
  assert.deepEqual(h.getThumbs(), { "hash-c": "data:image/webp;base64,CCC" });
  assert.equal(h.loader.inFlightCount(), 0);
}

async function testRemovedPreviewDropsStaleResult() {
  const room1 = makeRoom(1, [
    { playlistId: 10, hash: "hash-a", fileId: "file-a" },
    { playlistId: 11, hash: "hash-b", fileId: "file-b" },
  ]);
  const h = harness(room1);
  h.loader.mount();
  h.loader.sync(room1, h.getThumbs());

  // Remove playlist 11 (hash-b is no longer needed).
  const updated = makeRoom(1, [{ playlistId: 10, hash: "hash-a", fileId: "file-a" }]);
  h.setRoom(updated);
  h.loader.sync(updated, h.getThumbs());

  assert.equal(h.requests[1].signal.aborted, true);
  h.requests[1].d.resolve("data:image/webp;base64,REMOVED");
  await flush();
  assert.equal(h.getThumbs()["hash-b"], undefined);

  h.requests[0].d.resolve("data:image/webp;base64,AAA");
  await flush();
  assert.deepEqual(h.getThumbs(), { "hash-a": "data:image/webp;base64,AAA" });
  assert.equal(h.loader.inFlightCount(), 0);
}

async function testDisposeAndStrictRemount() {
  const room = makeRoom(1, [{ playlistId: 10, hash: "hash-a", fileId: "file-a" }]);
  const h = harness(room);
  h.loader.mount();
  h.loader.sync(room, h.getThumbs());
  h.loader.dispose();

  assert.equal(h.requests[0].signal.aborted, true);
  assert.equal(h.loader.inFlightCount(), 0);
  h.requests[0].d.resolve("data:image/webp;base64,OLD");
  await flush();
  assert.equal(h.getThumbs()["hash-a"], undefined);

  // Remount (React StrictMode).
  h.loader.mount();
  h.loader.sync(room, h.getThumbs());
  assert.equal(h.requests.length, 2);
  h.requests[1].d.resolve("data:image/webp;base64,NEW");
  await flush();
  assert.equal(h.getThumbs()["hash-a"], "data:image/webp;base64,NEW");
  assert.equal(h.loader.inFlightCount(), 0);
}

async function testFailureReleasesInFlightForRetry() {
  const room = makeRoom(1, [{ playlistId: 10, hash: "hash-a", fileId: "file-a" }]);
  const h = harness(room);
  h.loader.mount();
  h.loader.sync(room, h.getThumbs());

  h.requests[0].d.reject(new Error("network"));
  await flush();
  assert.equal(h.loader.inFlightCount(), 0);
  assert.equal(h.getThumbs()["hash-a"], undefined);

  h.loader.sync(room, h.getThumbs());
  assert.equal(h.requests.length, 2, "failed request should be retriable on next sync");
  h.requests[1].d.resolve("data:image/webp;base64,RETRY");
  await flush();
  assert.equal(h.getThumbs()["hash-a"], "data:image/webp;base64,RETRY");
}

async function main() {
  await testStaggeredCompletionWithRerender();
  await testDuplicateHashInSameBatch();
  await testWorkspaceSwitchDropsStaleResult();
  await testRemovedPreviewDropsStaleResult();
  await testDisposeAndStrictRemount();
  await testFailureReleasesInFlightForRetry();
  console.log("PASS preview-thumbs: 6/6 scenarios passed");
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
