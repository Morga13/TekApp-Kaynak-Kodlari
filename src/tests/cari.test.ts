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

  it("odendi=1 olan bakım, tahsilatlarda bakim_id eşleşmesi olmasa bile çift sayılmamalı", () => {
    const bakimlar: Bakim[] = [
      { id: 201, musteri_id: 10, tarih: "2026-09-01", parcalar: "[]", toplam: 9000, not: "", odendi: 1 }
    ];

    const tahsilatlar: Tahsilat[] = [
      { id: "ths_1", musteri_id: 10, tarih: "2026-09-05", tutar: 4000, aciklama: "Kısmi ödeme" }
    ];

    const ozet = getMusteriCariOzet(10, bakimlar, tahsilatlar);
    expect(ozet.tahsilEdilen).toBe(4000);
    expect(ozet.kalanBakiye).toBe(5000);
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
  it("odendi=1 ve tahsilat kaydı varken hareket listesinde çift alacak olmamalı", () => {
    const bakimlar: Bakim[] = [
      { id: 501, musteri_id: 40, tarih: "2026-09-01", parcalar: "[]", toplam: 5000, not: "", odendi: 1 }
    ];

    const tahsilatlar: Tahsilat[] = [
      { id: "ths_1", musteri_id: 40, tarih: "2026-09-01", tutar: 5000, aciklama: "Tam ödeme" }
    ];

    const hareketler = getMusteriCariHareketleri(40, bakimlar, tahsilatlar);
    const alacaklar = hareketler.filter(h => h.tip === "ALACAK");

    expect(alacaklar.length).toBe(1);
    expect(alacaklar[0].tutar).toBe(5000);
  });

  it("Hiç tahsilat yokken ve odendi=1 olsa bile hayalet alacak oluşmamalı", () => {
    const bakimlar: Bakim[] = [
      { id: 601, musteri_id: 50, tarih: "2026-09-01", parcalar: "[]", toplam: 3000, not: "", odendi: 1 }
    ];

    const hareketler = getMusteriCariHareketleri(50, bakimlar, []);
    const alacaklar = hareketler.filter(h => h.tip === "ALACAK");

    expect(alacaklar.length).toBe(0);
  });
});
