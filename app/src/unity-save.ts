/**
 * Reads what the Unity game saved in this browser, so that players keep it. Unity stores its settings as one file in
 * IndexedDB, in a form of its own. Nothing is ever written there: the Unity game still uses it (docs/PARITY.md).
 */
const DATABASE = "/idbfs";
const STORE = "FILE_DATA";
const HEADER_BYTES = 16;
// A value starts with its kind, or for a short text with its length.
const [LONG_TEXT, FLOAT, INTEGER] = [0x80, 0xfd, 0xfe];

export type UnitySave = Map<string, string | number>;

/** Returns null when Unity hasn't saved anything here. */
export async function readUnitySave(): Promise<UnitySave | null> {
  try {
    // Opening a database that isn't there would create it, and Unity expects to do that itself.
    if (typeof indexedDB === "undefined" || !(await indexedDB.databases()).some(({ name }) => name === DATABASE)) return null;
    const database = await result(indexedDB.open(DATABASE));
    try {
      if (!database.objectStoreNames.contains(STORE)) return null;
      const files = database.transaction(STORE).objectStore(STORE);
      const keys = (await result(files.getAllKeys())).map(String).filter((key) => key.endsWith("/PlayerPrefs"));
      // Another address of the build would have a folder of its own. The one used last counts.
      const saves = await Promise.all(keys.map((key) => result(database.transaction(STORE).objectStore(STORE).get(key))));
      saves.sort((a, b) => Number(b.timestamp) - Number(a.timestamp));
      return saves[0] ? parseUnitySave(saves[0].contents) : null;
    } finally {
      database.close();
    }
  } catch (error) {
    // A damaged save, or a browser that doesn't allow this, must never keep anyone from playing.
    console.warn("What the earlier version saved couldn't be read", error);
    return null;
  }
}

export function parseUnitySave(bytes: Uint8Array): UnitySave {
  const save: UnitySave = new Map();
  const text = new TextDecoder();
  if (text.decode(bytes.subarray(0, 8)) !== "UnityPrf") throw new Error("Not a file of settings from Unity");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = HEADER_BYTES;
  const take = (length: number) => {
    if (at + length > bytes.length) throw new Error("The settings from Unity end too early");
    at += length;
    return at - length;
  };
  const takeText = (length: number) => { const start = take(length); return text.decode(bytes.subarray(start, start + length)); };
  while (at < bytes.length) {
    const key = takeText(view.getUint8(take(1)));
    const kind = view.getUint8(take(1));
    if (kind < LONG_TEXT) save.set(key, takeText(kind));
    else if (kind === LONG_TEXT) save.set(key, takeText(view.getUint32(take(4), true)));
    else if (kind === FLOAT) save.set(key, view.getFloat32(take(4), true));
    else if (kind === INTEGER) save.set(key, view.getInt32(take(4), true));
    else throw new Error(`Unknown kind of setting from Unity: ${kind}`);
  }
  return save;
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
