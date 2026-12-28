/* Custom BGM tracks, stored on-device in IndexedDB (too large for
   localStorage, and deliberately never synced to the cloud). */

export type StoredTrack = {
  id: string;
  name: string;
  type: string;
  size: number;
  blob: Blob;
  addedAt: number;
};

const DB_NAME = "solo-levelling-custom-music";
const STORE = "tracks";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        t.oncomplete = () => db.close();
        t.onerror = () => reject(t.error);
      })
  );
}

export async function listTracks(): Promise<StoredTrack[]> {
  const all = await tx<StoredTrack[]>("readonly", (s) => s.getAll() as IDBRequest<StoredTrack[]>);
  return (all || []).sort((a, b) => a.addedAt - b.addedAt);
}

export async function putTrack(track: StoredTrack): Promise<void> {
  await tx("readwrite", (s) => s.put(track));
}

export async function deleteTrack(id: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(id));
}

export async function clearTracks(): Promise<void> {
  await tx("readwrite", (s) => s.clear());
}
