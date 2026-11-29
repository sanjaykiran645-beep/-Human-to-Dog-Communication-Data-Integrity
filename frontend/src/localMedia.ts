const DATABASE_NAME = "caninesense_local_media";
const STORE_NAME = "recordings";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open local recording storage."));
  });
}

export async function saveLocalRecording(id: string, audio: Blob): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(audio, id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Could not save this recording locally."));
    transaction.onabort = () => reject(transaction.error || new Error("Local recording save was aborted."));
  });
  database.close();
}

export async function getLocalRecordingUrl(id: string): Promise<string | null> {
  const database = await openDatabase();
  const audio = await new Promise<Blob | undefined>((resolve, reject) => {
    const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(id);
    request.onsuccess = () => resolve(request.result as Blob | undefined);
    request.onerror = () => reject(request.error || new Error("Could not load this local recording."));
  });
  database.close();
  return audio ? URL.createObjectURL(audio) : null;
}

export async function deleteLocalRecording(id: string): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Could not delete this local recording."));
    transaction.onabort = () => reject(transaction.error || new Error("Local recording deletion was aborted."));
  });
  database.close();
}
