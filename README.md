# Clothing Design Studio

Tarayıcıda üst giyim tasarımları hazırlamak için açık kaynaklı bir 2B stüdyo. Kalıp şablonu seçin, bölgeleri renklendirin, kumaş ve baskı yerleşimini düzenleyin, ardından teknik föyü ve üretim paketini dışa aktarın.

## Çalıştırma

Node.js 24 veya üzeri ile:

```sh
cd app/studio
npm ci
npm run dev
```

Terminalde gösterilen adresi açın. Uygulama varsayılan bir tasarım belgesiyle başlar.

## Geliştirme

`app/studio` dizininde `npm test` ile birim testlerini, `npm run typecheck` ile tip kontrolünü ve `npm run build` ile üretim derlemesini çalıştırın. Tarayıcı testleri için `npx playwright install chromium` ardından `npm run e2e` çalıştırın.

Stüdyonun kullandığı kumaş görünümü yardımcıları `app/material/src` altında bulunur.

[MIT lisansı](LICENSE)
