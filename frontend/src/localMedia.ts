const DATABASE_NAME = "caninesense_local_media";
const DATABASE_VERSION = 2;
const RECORDINGS_STORE = "recordings";
const DOG_PHOTOS_STORE = "dog_photos";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(RECORDINGS_STORE)) {
        database.createObjectStore(RECORDINGS_STORE);
      }
      if (!database.objectStoreNames.contains(DOG_PHOTOS_STORE)) {
        database.createObjectStore(DOG_PHOTOS_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open local recording storage."));
  });
}

export async function saveLocalRecording(id: string, audio: Blob): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(RECORDINGS_STORE, "readwrite");
    transaction.objectStore(RECORDINGS_STORE).put(audio, id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Could not save this recording locally."));
    transaction.onabort = () => reject(transaction.error || new Error("Local recording save was aborted."));
  });
  database.close();
}

export async function getLocalRecordingUrl(id: string): Promise<string | null> {
  const database = await openDatabase();
  const audio = await new Promise<Blob | undefined>((resolve, reject) => {
    const request = database.transaction(RECORDINGS_STORE, "readonly").objectStore(RECORDINGS_STORE).get(id);
    request.onsuccess = () => resolve(request.result as Blob | undefined);
    request.onerror = () => reject(request.error || new Error("Could not load this local recording."));
  });
  database.close();
  return audio ? URL.createObjectURL(audio) : null;
}

export async function deleteLocalRecording(id: string): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(RECORDINGS_STORE, "readwrite");
    transaction.objectStore(RECORDINGS_STORE).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Could not delete this local recording."));
    transaction.onabort = () => reject(transaction.error || new Error("Local recording deletion was aborted."));
  });
  database.close();
}

export async function saveLocalDogPhoto(id: string, photo: Blob): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(DOG_PHOTOS_STORE, "readwrite");
    transaction.objectStore(DOG_PHOTOS_STORE).put(photo, id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Could not save this dog portrait locally."));
    transaction.onabort = () => reject(transaction.error || new Error("Local dog portrait save was aborted."));
  });
  database.close();
}

export async function getLocalDogPhotoUrl(id: string): Promise<string | null> {
  const database = await openDatabase();
  const photo = await new Promise<Blob | undefined>((resolve, reject) => {
    const request = database.transaction(DOG_PHOTOS_STORE, "readonly").objectStore(DOG_PHOTOS_STORE).get(id);
    request.onsuccess = () => resolve(request.result as Blob | undefined);
    request.onerror = () => reject(request.error || new Error("Could not load this local dog portrait."));
  });
  database.close();
  return photo ? URL.createObjectURL(photo) : null;
}

export async function deleteLocalDogPhoto(id: string): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(DOG_PHOTOS_STORE, "readwrite");
    transaction.objectStore(DOG_PHOTOS_STORE).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Could not delete this local dog portrait."));
    transaction.onabort = () => reject(transaction.error || new Error("Local dog portrait deletion was aborted."));
  });
  database.close();
}

export async function clearAllLocalMedia(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  try {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction([RECORDINGS_STORE, DOG_PHOTOS_STORE], "readwrite");
      transaction.objectStore(RECORDINGS_STORE).clear();
      transaction.objectStore(DOG_PHOTOS_STORE).clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error("Could not clear local media."));
      transaction.onabort = () => reject(transaction.error || new Error("Local media clear was aborted."));
    });
    database.close();
  } catch {
    /* ignore if IndexedDB is unavailable */
  }
}
