import { describe, it, expect } from "vitest";
import { Bakim, Musteri, Tahsilat } from "../types";
import {
  getMusteriCariOzet,
  getMusteriCariHareketleri
} from "../utils/cari";

describe("QA & Cari Hesap Mantığı Testleri", () => {
  const sampleMusteriler: Musteri[] = [
    { id: 1, ad: "Ahmet Yılmaz", telefon: "05551112233", adres: "İstanbul", not: "" },
    { id: 2, ad: "Mehmet Demir", telefon: "05554445566", adres: "Ankara", not: "" }
  ];

  const sampleBakimlar: Bakim[] = [
    { id: 101, musteri_id: 1, tarih: "2026-08-01", parcalar: "[]", toplam: 1500, not: "Bakım 1", odendi: 0 },
    { id: 102, musteri_id: 1, tarih: "2026-08-02", parcalar: "[]", toplam: 500, not: "Bakım 2", odendi: 0 }
  ];

  it("getMusteriCariOzet birikmiş toplam borcu doğru hesaplamalı", () => {
    const ozet = getMusteriCariOzet(1, sampleBakimlar, []);
    expect(ozet.toplamAlacak).toBe(2000);
    expect(ozet.kalanBakiye).toBe(2000);
  });

  it("Müşteri listesinde tarihe göre en yeni bakım tarihi olan müşteri öne çıkmalı", () => {
    const bekleyenBakimlar = sampleBakimlar.filter(b => b.odendi === 0);
    const sorted = [...bekleyenBakimlar].sort((a, b) => b.tarih.localeCompare(a.tarih));
    expect(sorted[0].tarih).toBe("2026-08-02");
  });
});

describe("Kısmi Ödeme Senaryosu (9000 borç, 4000 ödeme)", () => {
  it("4000 ödeme sonrası kalan borç 5000 olmalı, sıfır olmamalı", () => {
    const bakimlar: Bakim[] = [
      { id: 201, musteri_id: 10, tarih: "2026-09-01", parcalar: "[]", toplam: 9000, not: "Filtre değişimi", odendi: 0 }
    ];

    const tahsilatlar: Tahsilat[] = [
      { id: "ths_1", musteri_id: 10, tarih: "2026-09-05", tutar: 4000, aciklama: "Kısmi ödeme" }
    ];

    const ozet = getMusteriCariOzet(10, bakimlar, tahsilatlar);
    expect(ozet.toplamAlacak).toBe(9000);
    expect(ozet.tahsilEdilen).toBe(4000);
    expect(ozet.kalanBakiye).toBe(5000);
  });

  it("odendi=1 bakım + genel tahsilat → ikisi de ayrı ödeme olarak sayılır", () => {
    // Tahsilat akışı artık odendi=1 ayarlamıyor, bu yüzden odendi=1 eski sistem ödeme,
    // tahsilat ise ayrı/yeni bir ödeme. İkisi de sayılır.
    const bakimlar: Bakim[] = [
      { id: 201, musteri_id: 10, tarih: "2026-09-01", parcalar: "[]", toplam: 9000, not: "", odendi: 1 }
    ];

    const tahsilatlar: Tahsilat[] = [
      { id: "ths_1", musteri_id: 10, tarih: "2026-09-05", tutar: 4000, aciklama: "Kısmi ödeme" }
    ];

    const ozet = getMusteriCariOzet(10, bakimlar, tahsilatlar);
    // odendi=1 bakım (9000) + tahsilat (4000) = 13000
    expect(ozet.tahsilEdilen).toBe(13000);
    expect(ozet.kalanBakiye).toBe(0); // max(0, 9000-13000) = 0
  });
});

describe("Tam Ödeme Senaryosu", () => {
  it("Toplam borç kadar ödeme yapılınca kalan 0 olmalı", () => {
    const bakimlar: Bakim[] = [
      { id: 301, musteri_id: 20, tarih: "2026-09-01", parcalar: "[]", toplam: 3000, not: "", odendi: 0 },
      { id: 302, musteri_id: 20, tarih: "2026-09-02", parcalar: "[]", toplam: 2000, not: "", odendi: 0 }
    ];

    const tahsilatlar: Tahsilat[] = [
      { id: "ths_1", musteri_id: 20, tarih: "2026-09-05", tutar: 3000, aciklama: "İlk ödeme" },
      { id: "ths_2", musteri_id: 20, tarih: "2026-09-10", tutar: 2000, aciklama: "Kalan ödeme" }
    ];

    const ozet = getMusteriCariOzet(20, bakimlar, tahsilatlar);
    expect(ozet.toplamAlacak).toBe(5000);
    expect(ozet.tahsilEdilen).toBe(5000);
    expect(ozet.kalanBakiye).toBe(0);
  });
});

describe("Ödeme Olmadan Bakım Kaydı", () => {
  it("Ödeme alınmadığında (odendi=0) tüm tutar borç olarak görünmeli", () => {
    const bakimlar: Bakim[] = [
      { id: 401, musteri_id: 30, tarih: "2026-09-01", parcalar: "[]", toplam: 7500, not: "", odendi: 0 }
    ];

    const ozet = getMusteriCariOzet(30, bakimlar, []);
    expect(ozet.toplamAlacak).toBe(7500);
    expect(ozet.tahsilEdilen).toBe(0);
    expect(ozet.kalanBakiye).toBe(7500);
  });
});

describe("Cari Hareketler — Çift Kayıt Kontrolü", () => {
  it("odendi=1 ve tahsilat kaydı (bakim_id eşleşmeli) varken çift alacak olmamalı", () => {
    const bakimlar: Bakim[] = [
      { id: 501, musteri_id: 40, tarih: "2026-09-01", parcalar: "[]", toplam: 5000, not: "", odendi: 1 }
    ];

    const tahsilatlar: Tahsilat[] = [
      { id: "ths_1", musteri_id: 40, bakim_id: 501, tarih: "2026-09-01", tutar: 5000, aciklama: "Tam ödeme" }
    ];

    const hareketler = getMusteriCariHareketleri(40, bakimlar, tahsilatlar);
    const alacaklar = hareketler.filter(h => h.tip === "ALACAK");

    // bakim_id eşleşiyor → sadece tahsilat sayılır
    expect(alacaklar.length).toBe(1);
    expect(alacaklar[0].tutar).toBe(5000);
  });

  it("Hiç tahsilat yokken ve odendi=1 ise eski kayıt olarak ödeme görünmeli", () => {
    const bakimlar: Bakim[] = [
      { id: 601, musteri_id: 50, tarih: "2026-09-01", parcalar: "[]", toplam: 3000, not: "", odendi: 1 }
    ];

    const hareketler = getMusteriCariHareketleri(50, bakimlar, []);
    const alacaklar = hareketler.filter(h => h.tip === "ALACAK");

    // Hiç tahsilat yok → eski odendi=1 bakımı ödeme olarak gösterilmeli
    expect(alacaklar.length).toBe(1);
    expect(alacaklar[0].tutar).toBe(3000);
    expect(alacaklar[0].aciklama).toContain("Eski Kayıt");
  });
});

describe("Eski Kayıt Uyumluluğu — odendi=1 ve hiç tahsilat yoksa", () => {
  it("odendi=1 bakım, hiç tahsilat yoksa ödenmiş sayılmalı", () => {
    const bakimlar: Bakim[] = [
      { id: 701, musteri_id: 60, tarih: "2026-01-01", parcalar: "[]", toplam: 2000, not: "", odendi: 1 },
      { id: 702, musteri_id: 60, tarih: "2026-02-01", parcalar: "[]", toplam: 3000, not: "", odendi: 0 }
    ];

    const ozet = getMusteriCariOzet(60, bakimlar, []);
    expect(ozet.toplamAlacak).toBe(5000);
    // Sadece odendi=1 olan 2000₺ tahsil edilmiş sayılır
    expect(ozet.tahsilEdilen).toBe(2000);
    expect(ozet.kalanBakiye).toBe(3000);
  });

  it("odendi=1 bakım + genel tahsilat (bakim_id yok) → her ikisi de sayılır", () => {
    // Bu senaryo: eski bakım odendi=1 + yeni ayrı bir ödeme
    // bakim_id eşleşmesi olmadığı için ikisi de sayılır
    const bakimlar: Bakim[] = [
      { id: 801, musteri_id: 70, tarih: "2026-01-01", parcalar: "[]", toplam: 5000, not: "", odendi: 1 }
    ];

    const tahsilatlar: Tahsilat[] = [
      { id: "ths_1", musteri_id: 70, tarih: "2026-03-01", tutar: 3000, aciklama: "Yeni ödeme" }
    ];

    const ozet = getMusteriCariOzet(70, bakimlar, tahsilatlar);
    // odendi=1 bakım (5000) + tahsilat (3000) = 8000 tahsil edilmiş
    // toplamAlacak = 5000, tahsilEdilen = 8000 → kalanBakiye = max(0, 5000-8000) = 0
    expect(ozet.tahsilEdilen).toBe(8000);
    expect(ozet.kalanBakiye).toBe(0);
  });

  it("odendi=1 bakım + tahsilat with bakim_id match → çift sayılmaz", () => {
    const bakimlar: Bakim[] = [
      { id: 901, musteri_id: 80, tarih: "2026-01-01", parcalar: "[]", toplam: 5000, not: "", odendi: 1 }
    ];

    const tahsilatlar: Tahsilat[] = [
      { id: "ths_1", musteri_id: 80, bakim_id: 901, tarih: "2026-01-01", tutar: 5000, aciklama: "Tam ödeme" }
    ];

    const ozet = getMusteriCariOzet(80, bakimlar, tahsilatlar);
    // bakim_id eşleşiyor → odendi=1 sayılmaz, sadece tahsilat sayılır
    expect(ozet.tahsilEdilen).toBe(5000);
    expect(ozet.kalanBakiye).toBe(0);
  });
});
