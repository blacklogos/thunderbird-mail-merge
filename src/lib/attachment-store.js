// Attachment files picked by the user, kept in the add-on's IndexedDB so a run
// can resume after a Thunderbird restart without asking for the folder again.
// Key: "<campaignId>/<lowercased file name>", value: the File (a Blob).

const DB = "mail-merge-files";
const STORE = "files";

function open() {
  return new Promise((ok, fail) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((ok, fail) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); ok(result?.result ?? result); };
    t.onerror = () => { db.close(); fail(t.error); };
  });
}

const key = (campaignId, name) => `${campaignId}/${name.toLowerCase()}`;

// Replaces the campaign's stored files with the picked ones.
export async function storeFiles(campaignId, files) {
  await clearFiles(campaignId);
  await tx("readwrite", (s) => { for (const f of files) s.put(f, key(campaignId, f.name)); });
}

export async function clearFiles(campaignId) {
  const range = IDBKeyRange.bound(`${campaignId}/`, `${campaignId}/￿`);
  await tx("readwrite", (s) => s.delete(range));
}

// Every stored File of a campaign (used by export).
export async function allFiles(campaignId) {
  const range = IDBKeyRange.bound(`${campaignId}/`, `${campaignId}/￿`);
  return (await tx("readonly", (s) => s.getAll(range))) || [];
}

// [{ name, size }] for matching and display.
export async function listFiles(campaignId) {
  return (await allFiles(campaignId)).map((f) => ({ name: f.name, size: f.size }));
}

export async function getFile(campaignId, name) {
  return tx("readonly", (s) => s.get(key(campaignId, name)));
}
