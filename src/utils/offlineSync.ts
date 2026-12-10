import { Network, ConnectionStatus } from "@capacitor/network";
import { Musteri, Bakim, Tahsilat } from "../types";
import {
  saveMusteri,
  deleteMusteri,
  saveBakim,
  updateBakim,
  deleteBakim,
  saveParca,
  deleteParca,
  saveTahsilatToSupabase,
  deleteTahsilatFromSupabase,
} from "../db/supabase";

/**
 * Çevrimdışı işlemlerde tekrar denemelerde çift kayıt oluşmaması için UUID üretir.
 */
export function generateClientUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface QueueItem {
  id: string;
  type:
    | "SAVE_MUSTERI"
    | "DELETE_MUSTERI"
    | "SAVE_BAKIM"
    | "UPDATE_BAKIM"
    | "DELETE_BAKIM"
    | "SAVE_PARCA"
    | "DELETE_PARCA"
    | "SAVE_TAHSILAT"
    | "DELETE_TAHSILAT";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any;
  timestamp: number;
  retryCount: number;
}

const OFFLINE_QUEUE_KEY = "tekapp_offline_queue";

// ─── KUYRUK YÖNETİMİ (OFFLINE QUEUE) ───────────────────────────
export function getOfflineQueue(): QueueItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(queue: QueueItem[]): void {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  } catch { /* ignore */ }
}

export function addToOfflineQueue(
  type: QueueItem["type"],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any
): QueueItem {
  const queue = getOfflineQueue();
  const newItem: QueueItem = {
    id: `queue_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    type,
    payload,
    timestamp: Date.now(),
    retryCount: 0,
  };
  queue.push(newItem);
  saveOfflineQueue(queue);
  return newItem;
}

export function removeFromOfflineQueue(id: string): void {
  const queue = getOfflineQueue().filter((item) => item.id !== id);
  saveOfflineQueue(queue);
}

// ─── İNTERNET BAĞLANTI DİNLEYİCİSİ ─────────────────────────────
type NetworkChangeCallback = (connected: boolean) => void;

export function initNetworkListener(onStatusChange: NetworkChangeCallback): () => void {
  let isSubscribed = true;

  // Başlangıç durumu kontrolü
  Network.getStatus().then((status: ConnectionStatus) => {
    if (isSubscribed) onStatusChange(status.connected);
  }).catch(() => {
    if (isSubscribed) onStatusChange(navigator.onLine);
  });

  // Capacitor Network Event Listener
  const listenerPromise = Network.addListener("networkStatusChange", (status: ConnectionStatus) => {
    if (isSubscribed) onStatusChange(status.connected);
  });

  // Web Tarayıcı Fallback Dinleyicileri
  const handleOnline = () => { if (isSubscribed) onStatusChange(true); };
  const handleOffline = () => { if (isSubscribed) onStatusChange(false); };

  window.addEventListener("online", handleOnline);
  window.addEventListener("offline", handleOffline);

  return () => {
    isSubscribed = false;
    listenerPromise.then((handle) => handle.remove()).catch(() => {});
    window.removeEventListener("online", handleOnline);
    window.removeEventListener("offline", handleOffline);
  };
}

// ─── OTOMATİK SENKRONİZASYON MOTORU ───────────────────────────
let isSyncing = false;
let syncStartedAt = 0;

export async function processOfflineQueue(onSyncSuccess?: () => void | Promise<void>): Promise<{ syncedCount: number; errors: number }> {
  // Zaman aşımı güvenliği: 30 saniyeden fazla kilitli kalırsa sıfırla
  if (isSyncing) {
    if (Date.now() - syncStartedAt > 30_000) {
      console.warn("Offline sync kilidi 30 saniye aşıldı, sıfırlanıyor.");
      isSyncing = false;
    } else {
      return { syncedCount: 0, errors: 0 };
    }
  }
  
  const queue = getOfflineQueue();
  if (queue.length === 0) return { syncedCount: 0, errors: 0 };

  isSyncing = true;
  syncStartedAt = Date.now();
  let syncedCount = 0;
  let errorCount = 0;

  try {
    for (const item of queue) {
      try {
        switch (item.type) {
          case "SAVE_MUSTERI":
            await saveMusteri(item.payload);
            break;
          case "DELETE_MUSTERI":
            await deleteMusteri(item.payload.id);
            break;
          case "SAVE_BAKIM":
            await saveBakim(item.payload);
            break;
          case "UPDATE_BAKIM":
            await updateBakim(item.payload.id, item.payload.updates);
            break;
          case "DELETE_BAKIM":
            await deleteBakim(item.payload.id);
            break;
          case "SAVE_PARCA":
            await saveParca(item.payload);
            break;
          case "DELETE_PARCA":
            await deleteParca(item.payload.id);
            break;
          case "SAVE_TAHSILAT":
            await saveTahsilatToSupabase(item.payload);
            break;
          case "DELETE_TAHSILAT":
            await deleteTahsilatFromSupabase(item.payload.id);
            break;
        }

        removeFromOfflineQueue(item.id);
        syncedCount++;
      } catch (err: any) {
        console.error(`Offline queue sync failed for ${item.type}:`, err);
        errorCount++;
        // İnternet veya bağlantı hatası ise sırayı kes, daha sonra tekrar dene
        const isNetworkErr = err?.message?.toLowerCase().includes("fetch") ||
          err?.message?.toLowerCase().includes("network") ||
          !navigator.onLine;
        if (isNetworkErr) break;
      }
    }

    if (syncedCount > 0 && onSyncSuccess) {
      try {
        await onSyncSuccess();
      } catch (err) {
        console.error("onSyncSuccess callback hatası:", err);
      }
    }
  } finally {
    // GARANTI: isSyncing her zaman sıfırlanır — hata olsa bile
    isSyncing = false;
  }

  return { syncedCount, errors: errorCount };
}

/**
 * Sunucudan çekilen verilerin üzerine henüz senkronize edilmemiş yerel kuyruk işlemlerini uygular.
 * Böylece çevrimdışı silinen bir borç/bakım veya eklenen bir tahsilat yenileme sırasında kaybolmaz.
 */
export function applyOfflineQueueOverlay(
  serverData: {
    musteriler: Musteri[];
    bakimlar: Bakim[];
    tahsilatlar: Tahsilat[];
  },
  queue: QueueItem[] = getOfflineQueue()
): {
  musteriler: Musteri[];
  bakimlar: Bakim[];
  tahsilatlar: Tahsilat[];
} {
  if (!queue || queue.length === 0) return serverData;

  let musteriler = [...serverData.musteriler];
  let bakimlar = [...serverData.bakimlar];
  let tahsilatlar = [...serverData.tahsilatlar];

  for (const item of queue) {
    switch (item.type) {
      case "DELETE_MUSTERI": {
        const delId = Number(item.payload?.id);
        musteriler = musteriler.filter((m) => Number(m.id) !== delId);
        bakimlar = bakimlar.filter((b) => Number(b.musteri_id) !== delId);
        tahsilatlar = tahsilatlar.filter((t) => Number(t.musteri_id) !== delId);
        break;
      }
      case "SAVE_BAKIM": {
        if (item.payload && typeof item.payload === "object") {
          const tempId = item.payload._localId || -Math.abs(item.timestamp);
          if (!bakimlar.some((b) => b.id === tempId)) {
            bakimlar = [{ ...item.payload, id: tempId }, ...bakimlar];
          }
        }
        break;
      }
      case "UPDATE_BAKIM": {
        const targetId = Number(item.payload?.id);
        const updates = item.payload?.updates || {};
        bakimlar = bakimlar.map((b) =>
          Number(b.id) === targetId ? { ...b, ...updates } : b
        );
        break;
      }
      case "DELETE_BAKIM": {
        const delId = Number(item.payload?.id);
        bakimlar = bakimlar.filter((b) => Number(b.id) !== delId);
        break;
      }
      case "SAVE_TAHSILAT": {
        const t = item.payload as Tahsilat | undefined;
        if (t && t.id && !tahsilatlar.some((existing) => existing.id === t.id)) {
          tahsilatlar = [t, ...tahsilatlar];
        }
        break;
      }
      case "DELETE_TAHSILAT": {
        const delId = item.payload?.id;
        tahsilatlar = tahsilatlar.filter((t) => t.id !== delId);
        break;
      }
    }
  }

  return { musteriler, bakimlar, tahsilatlar };
}
