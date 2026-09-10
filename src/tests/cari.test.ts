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

  it("odendi=1 bakım + aynı tutarda genel tahsilat → çift sayılmaz, bakiye sıfır kalır", () => {
    // Bakım 9000 (odendi=1) ve tahsilat 9000 → toplam ödeme 9000 olmalı, 18000 olmamalı
    const bakimlar: Bakim[] = [
      { id: 201, musteri_id: 10, tarih: "2026-09-01", parcalar: "[]", toplam: 9000, not: "", odendi: 1 }
    ];

    const tahsilatlar: Tahsilat[] = [
      { id: "ths_1", musteri_id: 10, tarih: "2026-09-05", tutar: 9000, aciklama: "Tahsilat" }
    ];

    const ozet = getMusteriCariOzet(10, bakimlar, tahsilatlar);
    expect(ozet.toplamAlacak).toBe(9000);
    expect(ozet.tahsilEdilen).toBe(9000);
    expect(ozet.kalanBakiye).toBe(0);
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

  it("Yusuf Boyacı Senaryosu: odendi=1 (1500₺) + tahsilat (1500₺) sonrası yeni bakım (1000₺, odendi=0) borç olarak görünmeli", () => {
    const bakimlar: Bakim[] = [
      { id: 148, musteri_id: 155, tarih: "2026-08-06", parcalar: "[]", toplam: 1500, not: "", odendi: 1 },
      { id: 912, musteri_id: 155, tarih: "2026-09-10", parcalar: "[]", toplam: 1000, not: "", odendi: 0 }
    ];

    const tahsilatlar: Tahsilat[] = [
      { id: "ths_155", musteri_id: 155, tarih: "2026-08-12", tutar: 1500, aciklama: "Tahsilat" }
    ];

    const ozet = getMusteriCariOzet(155, bakimlar, tahsilatlar);
    expect(ozet.toplamAlacak).toBe(2500);
    expect(ozet.tahsilEdilen).toBe(1500);
    // 1500 tahsilat ilk bakımı kapatır, yeni 1000 TL bakım borç olarak kalmalıdır (sıfırlanmaz!)
    expect(ozet.kalanBakiye).toBe(1000);
  });

  it("H Mahmut Erdoğan Senaryosu: odendi=1 (1200₺) + tahsilat (1200₺) sonrası ödenmemiş bakımlar eksiksiz borç yazmalı", () => {
    const bakimlar: Bakim[] = [
      { id: 329, musteri_id: 271, tarih: "2026-08-21", parcalar: "[]", toplam: 1200, not: "", odendi: 1 },
      { id: 871, musteri_id: 271, tarih: "2026-09-09", parcalar: "[]", toplam: 600, not: "", odendi: 0 },
      { id: 914, musteri_id: 271, tarih: "2026-09-10", parcalar: "[]", toplam: 1400, not: "", odendi: 0 }
    ];

    const tahsilatlar: Tahsilat[] = [
      { id: "ths_271", musteri_id: 271, tarih: "2026-08-21", tutar: 1200, aciklama: "Tahsilat" }
    ];

    const ozet = getMusteriCariOzet(271, bakimlar, tahsilatlar);
    expect(ozet.toplamAlacak).toBe(3200);
    expect(ozet.tahsilEdilen).toBe(1200);
    // 600 + 1400 = 2000 TL ödenmemiş bakım borcu kalmalıdır
    expect(ozet.kalanBakiye).toBe(2000);
  });
});
