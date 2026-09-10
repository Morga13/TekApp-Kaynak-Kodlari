import { Bakim, Tahsilat, Taksit, CariHareket } from "../types";

const TAHSILATLAR_KEY = "tekapp_tahsilatlar";
const TAKSITLER_KEY = "tekapp_taksitler";

// ─────────────────────────────────────────
// LOCAL STORAGE YÖNETİMİ
// ─────────────────────────────────────────

export function getTahsilatlar(): Tahsilat[] {
  if (typeof window === "undefined") return [];
  try {
    const data = localStorage.getItem(TAHSILATLAR_KEY);
    if (!data) return [];
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveTahsilat(tahsilat: Omit<Tahsilat, "id"> & { id?: string }): Tahsilat[] {
  const list = getTahsilatlar();
  const newObj: Tahsilat = {
    ...tahsilat,
    id: tahsilat.id || `ths_${Date.now()}_${Math.floor(Math.random() * 1000)}`
  };
  list.push(newObj);
  try {
    localStorage.setItem(TAHSILATLAR_KEY, JSON.stringify(list));
  } catch { /* ignore */ }
  return list;
}

export function deleteTahsilat(id: string): Tahsilat[] {
  const list = getTahsilatlar().filter(t => t.id !== id);
  try {
    localStorage.setItem(TAHSILATLAR_KEY, JSON.stringify(list));
  } catch { /* ignore */ }
  return list;
}

export function getTaksitler(): Taksit[] {
  if (typeof window === "undefined") return [];
  try {
    const data = localStorage.getItem(TAKSITLER_KEY);
    if (!data) return [];
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveTaksitler(yeniTaksitler: Taksit[]): Taksit[] {
  const mevcut = getTaksitler();
  // Yeni gelen taksitler varsa id eşleşmesiyle güncelle veya ekle
  const map = new Map<string, Taksit>();
  mevcut.forEach(t => map.set(t.id, t));
  yeniTaksitler.forEach(t => map.set(t.id, t));

  const list = Array.from(map.values());
  try {
    localStorage.setItem(TAKSITLER_KEY, JSON.stringify(list));
  } catch { /* ignore */ }
  return list;
}

export function updateTaksitDurumu(taksitId: string, odendi: boolean, odemeTarihi?: string): { taksitler: Taksit[]; tahsilatlar: Tahsilat[] } {
  const taksitler = getTaksitler();
  const index = taksitler.findIndex(t => t.id === taksitId);
  let tahsilatlar = getTahsilatlar();

  if (index !== -1) {
    const target = taksitler[index];
    const eskiOdendi = target.odendi;
    target.odendi = odendi;
    target.odeme_tarihi = odendi ? (odemeTarihi || new Date().toISOString().split("T")[0]) : undefined;
    taksitler[index] = target;

    try {
      localStorage.setItem(TAKSITLER_KEY, JSON.stringify(taksitler));
    } catch { /* ignore */ }

    // Eğer taksit ödendiye çekildiyse ve önceden ödenmediyse, otomatik olarak Tahsilat (- Alacak) ekle
    if (odendi && !eskiOdendi) {
      tahsilatlar = saveTahsilat({
        musteri_id: target.musteri_id,
        bakim_id: target.bakim_id,
        taksit_id: target.id,
        tarih: target.odeme_tarihi || new Date().toISOString().split("T")[0],
        tutar: target.tutar,
        aciklama: `${target.taksit_no}/${target.toplam_taksit}. Taksit Ödemesi`
      });
    } else if (!odendi && eskiOdendi) {
      // Eğer ödeme iptal edildiyse, bu takside ait ilişkili tahsilat kaydını sil
      const iliskiliTahsilat = tahsilatlar.find(th => th.taksit_id === taksitId);
      if (iliskiliTahsilat) {
        tahsilatlar = deleteTahsilat(iliskiliTahsilat.id);
      }
    }
  }

  return { taksitler, tahsilatlar };
}

export function deleteTaksitPlan(bakimId: number): Taksit[] {
  const taksitler = getTaksitler().filter(t => t.bakim_id !== bakimId);
  try {
    localStorage.setItem(TAKSITLER_KEY, JSON.stringify(taksitler));
  } catch { /* ignore */ }
  return taksitler;
}

// ─────────────────────────────────────────
// HESAPLAMA & CARİ EKSTRE FONKSİYONLARI
// ─────────────────────────────────────────

export interface MusteriCariOzet {
  toplamAlacak: number;  // (+) Müşteriye sunulan hizmet/cihaz satışı toplamı
  tahsilEdilen: number;  // (-) Müşteriden alınan toplam ödeme
  kalanBakiye: number;   // Güncel Alacak / Net Borç (toplamAlacak - tahsilEdilen)
}

export function getMusteriCariOzet(
  musteriId: number,
  bakimlar: Bakim[],
  tahsilatlar: Tahsilat[] = getTahsilatlar()
): MusteriCariOzet {
  const mBakimlar = bakimlar.filter(b => Number(b.musteri_id) === Number(musteriId));
  const mTahsilatlar = tahsilatlar.filter(t => Number(t.musteri_id) === Number(musteriId));

  // Toplam Alacak = Müşteriye yapılan tüm bakım ve satışların genel toplamı
  const toplamAlacak = mBakimlar.reduce((sum, b) => sum + (b.toplam || 0), 0);

  // Peşin / kapatılmış bakımlar tutarı (odendi = 1)
  const sPaid = mBakimlar.filter(b => b.odendi === 1).reduce((sum, b) => sum + (b.toplam || 0), 0);
  // Açıkta / borçta olan bakımlar tutarı (odendi = 0)
  const sUnpaid = mBakimlar.filter(b => b.odendi === 0).reduce((sum, b) => sum + (b.toplam || 0), 0);
  // Tahsilatlar tablosundaki ödemeler toplamı
  const sTahsilat = mTahsilatlar.reduce((sum, t) => sum + (t.tutar || 0), 0);

  // ÇİFT SAYIM VE HAYALET BAKİYE ÇÖZÜMÜ:
  // Sistemde geçmişte "Ödeme Al" yapıldığında hem tahsilatlar tablosuna kayıt atılmış
  // hem de bakım odendi=1 yapılmıştır. Bu yüzden tahsilatlar öncelikle kapatılmış (odendi=1)
  // bakımlarla eşleşir. Kalan tahsilat fazlası varsa, açıkta olan (odendi=0) bakımlardan düşer.
  const tahsilatForUnpaid = Math.max(0, sTahsilat - sPaid);
  const kalanBakiye = Math.max(0, sUnpaid - tahsilatForUnpaid);
  const tahsilEdilen = Math.max(0, toplamAlacak - kalanBakiye);

  return {
    toplamAlacak,
    tahsilEdilen,
    kalanBakiye
  };
}

export function getMusteriCariHareketleri(
  musteriId: number,
  bakimlar: Bakim[],
  tahsilatlar: Tahsilat[] = getTahsilatlar()
): CariHareket[] {
  const mBakimlar = bakimlar.filter(b => Number(b.musteri_id) === Number(musteriId));
  const mTahsilatlar = tahsilatlar.filter(t => Number(t.musteri_id) === Number(musteriId));

  const hareketler: CariHareket[] = [];

  // 1. Borç Hareketleri (Bakım / Hizmet / Cihaz Satışı)
  for (const b of mBakimlar) {
    const isSatisi = b.is_cihaz_satisi || b.not?.toLowerCase().includes("cihaz satışı") || b.not?.toLowerCase().includes("cihaz satisi");
    hareketler.push({
      id: `bakim_${b.id}`,
      musteri_id: b.musteri_id,
      tarih: b.tarih,
      tip: "BORC",
      kategori: isSatisi ? "CIHAZ_SATISI" : "BAKIM",
      tutar: b.toplam || 0,
      baslik: isSatisi ? "📱 Cihaz Satışı" : "🛠️ Hizmet / Bakım",
      aciklama: b.not || (isSatisi ? "Cihaz satışı yapıldı" : "Servis ve bakım hizmeti"),
      ref_id: b.id
    });
  }

  // 2. Alacak Hareketleri (Tahsilatlar / Ödemeler)
  for (const t of mTahsilatlar) {
    const isTaksit = Boolean(t.taksit_id || t.aciklama?.includes("Taksit"));
    hareketler.push({
      id: t.id,
      musteri_id: t.musteri_id,
      tarih: t.tarih,
      tip: "ALACAK",
      kategori: isTaksit ? "TAKSIT_ODEMESI" : "TAHSILAT",
      tutar: t.tutar || 0,
      baslik: isTaksit ? "💳 Taksit Ödemesi Alındı" : "💵 Ödeme Alındı",
      aciklama: t.aciklama || "Tahsilat yapıldı",
      ref_id: t.id
    });
  }

  // 3. Tahsilatlar tablosunda ayrıca yer almayan peşin ödenmiş (odendi=1) bakımlar için Alacak hareketi
  const sTahsilat = mTahsilatlar.reduce((sum, t) => sum + (t.tutar || 0), 0);
  let availableTahsilatCredit = sTahsilat;

  for (const b of mBakimlar) {
    if (b.odendi === 1) {
      const tutar = b.toplam || 0;
      if (availableTahsilatCredit >= tutar) {
        // Bu bakım zaten tahsilatlar tablosundaki bir ödeme ile temsil ediliyor, çift kayıt ekleme!
        availableTahsilatCredit -= tutar;
      } else {
        // Tahsilat tablosunda karşılığı olmayan kısım için peşin ödeme hareketi ekle
        const kalanTutar = tutar - availableTahsilatCredit;
        availableTahsilatCredit = 0;
        hareketler.push({
          id: `eski_odeme_${b.id}`,
          musteri_id: b.musteri_id,
          tarih: b.tarih,
          tip: "ALACAK",
          kategori: "TAHSILAT",
          tutar: kalanTutar,
          baslik: "💵 Peşin Ödeme",
          aciklama: "Peşin / Kapatılmış (Eski Kayıt)",
          ref_id: b.id
        });
      }
    }
  }

  return hareketler.sort((a, b) => b.tarih.localeCompare(a.tarih));
}

// ─────────────────────────────────────────
// TAKSİT PLANI OLUŞTURMA YARDIMCISI
// ─────────────────────────────────────────

export function generateTaksitPlani(
  musteriId: number,
  bakimId: number | undefined,
  toplamTutar: number,
  taksitSayisi: number,
  baslangicVadeTarihi: string // YYYY-MM-DD
): Taksit[] {
  if (taksitSayisi <= 0 || toplamTutar <= 0) return [];

  const taksitler: Taksit[] = [];
  const birimTutar = Math.round(toplamTutar / taksitSayisi);
  let biriken = 0;

  const baseDate = new Date(baslangicVadeTarihi);

  for (let i = 1; i <= taksitSayisi; i++) {
    // Son taksitte yuvarlama farkını düzelt
    const tutar = i === taksitSayisi ? Math.max(0, toplamTutar - biriken) : birimTutar;
    biriken += tutar;

    const vadeDate = new Date(baseDate);
    vadeDate.setMonth(baseDate.getMonth() + (i - 1));
    const vadeStr = vadeDate.toISOString().split("T")[0];

    taksitler.push({
      id: `tks_${Date.now()}_${i}_${Math.floor(Math.random() * 1000)}`,
      musteri_id: musteriId,
      bakim_id: bakimId,
      taksit_no: i,
      toplam_taksit: taksitSayisi,
      tutar,
      vade_tarihi: vadeStr,
      odendi: false
    });
  }

  return taksitler;
}
