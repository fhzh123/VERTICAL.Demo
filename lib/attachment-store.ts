import type { PreparedAttachment } from "./attachments";

const storeName = "sessions";

function openAttachmentDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("seldongi.attachments", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openAttachmentDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = run(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? new Error("브라우저에 첨부 파일을 저장할 수 없습니다."));
    });
  } finally {
    db.close();
  }
}

export async function readAttachments(sessionId: string): Promise<PreparedAttachment[]> {
  return (await withStore("readonly", (store) => store.get(sessionId))) ?? [];
}

export function writeAttachments(sessionId: string, files: PreparedAttachment[]) {
  return withStore("readwrite", (store) => {
    const read = store.get(sessionId);
    read.onsuccess = () => store.put([...(read.result ?? []), ...files], sessionId);
    return read;
  });
}

export function deleteAttachments(sessionId: string) {
  return withStore("readwrite", (store) => store.delete(sessionId));
}
