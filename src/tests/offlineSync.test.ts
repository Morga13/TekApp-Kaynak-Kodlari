import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  getOfflineQueue,
  addToOfflineQueue,
  removeFromOfflineQueue,
  processOfflineQueue,
  applyOfflineQueueOverlay,
  generateClientUuid,
} from "../utils/offlineSync";
import * as supabaseDb from "../db/supabase";

describe("Offline Sync Queue & Engine Tests", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("addToOfflineQueue yeni bir öğeyi kuyruğa eklemeli ve localStorage'a kaydetmelidir", () => {
    const item = addToOfflineQueue("SAVE_MUSTERI", { ad: "Test Müşteri", telefon: "0555" });
    expect(item).toBeDefined();
    expect(item.type).toBe("SAVE_MUSTERI");
    expect(item.payload.ad).toBe("Test Müşteri");

    const queue = getOfflineQueue();
    expect(queue.length).toBe(1);
    expect(queue[0].id).toBe(item.id);
  });

  it("removeFromOfflineQueue belirtilen öğeyi kuyruktan çıkarmalıdır", () => {
    const item1 = addToOfflineQueue("SAVE_MUSTERI", { ad: "Müşteri 1" });
    const item2 = addToOfflineQueue("SAVE_BAKIM", { toplam: 1000 });

    expect(getOfflineQueue().length).toBe(2);

    removeFromOfflineQueue(item1.id);
    const queue = getOfflineQueue();
    expect(queue.length).toBe(1);
    expect(queue[0].id).toBe(item2.id);
  });

  it("processOfflineQueue boş kuyruğunda 0 senkronize öğe dönmelidir", async () => {
    const res = await processOfflineQueue();
    expect(res.syncedCount).toBe(0);
    expect(res.errors).toBe(0);
  });

  it("processOfflineQueue SAVE_TAHSILAT ve DELETE_TAHSILAT işlemlerini Supabase'e senkronize etmelidir", async () => {
    const saveSpy = vi.spyOn(supabaseDb, "saveTahsilatToSupabase").mockResolvedValue([]);
    const delSpy = vi.spyOn(supabaseDb, "deleteTahsilatFromSupabase").mockResolvedValue([]);

    const uuid = generateClientUuid();
    addToOfflineQueue("SAVE_TAHSILAT", {
      id: uuid,
      musteri_id: 10,
      tarih: "2026-12-10",
      tutar: 2400,
      aciklama: "Tahsilat",
    });
    addToOfflineQueue("DELETE_TAHSILAT", { id: "ths_old_1" });

    const res = await processOfflineQueue();
    expect(res.syncedCount).toBe(2);
    expect(res.errors).toBe(0);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(delSpy).toHaveBeenCalledWith("ths_old_1");
    expect(getOfflineQueue().length).toBe(0);
  });

  it("applyOfflineQueueOverlay senkronize edilmemiş DELETE_BAKIM ve SAVE_TAHSILAT işlemlerini korumalıdır", () => {
    const uuid = generateClientUuid();
    addToOfflineQueue("DELETE_BAKIM", { id: 501 });
    addToOfflineQueue("SAVE_TAHSILAT", {
      id: uuid,
      musteri_id: 20,
      tarih: "2026-12-10",
      tutar: 2400,
      aciklama: "Tahsilat",
    });
    addToOfflineQueue("DELETE_TAHSILAT", { id: "ths_deleted" });

    const result = applyOfflineQueueOverlay({
      musteriler: [{ id: 10, ad: "Test", telefon: "", adres: "", not: "" }],
      bakimlar: [
        { id: 501, musteri_id: 10, tarih: "2026-12-01", parcalar: "[]", toplam: 2400, not: "", odendi: 0 },
        { id: 502, musteri_id: 20, tarih: "2026-12-01", parcalar: "[]", toplam: 2400, not: "", odendi: 0 },
      ],
      tahsilatlar: [
        { id: "ths_deleted", musteri_id: 10, tarih: "2026-12-02", tutar: 500, aciklama: "Eski" },
      ],
    });

    expect(result.bakimlar.map((b) => b.id)).toEqual([502]);
    expect(result.tahsilatlar.map((t) => t.id)).toEqual([uuid]);
  });

  it("generateClientUuid benzersiz geçerli UUID üretmelidir", () => {
    const id1 = generateClientUuid();
    const id2 = generateClientUuid();
    expect(id1).not.toBe(id2);
    expect(id1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  });
});
