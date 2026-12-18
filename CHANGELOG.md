# CHANGELOG.md — Değişiklik Günlüğü

Kullanıcı ve geliştirici açısından anlamlı değişikliklerin kronolojik geçmişi (en yeni kayıt üstte).

---

## [0.1.1-second-brain] - 2026-12-18

### Eklenen
- Üç katmanlı **İkinci Beyin** proje hafızası altyapısı kuruldu: `AGENTS.md`, `MASTER.md`, `docs/STATUS.md` ve `docs/brain/{PREFERENCES,RESTRICTIONS,INSTRUCTIONS,MISTAKES,DECISIONS,ROADMAP,IDEAS,VERIFICATION,WORK_LOG}.md`.
- Çevrimdışı testler için 53 sahne varlığını sabit commit'ten SHA-256 ile doğrulayıp önbelleğe alan `scripts/warm-selvi-cache.mjs` betiği eklendi.

### Düzeltilen
- `src/lib/aistudio-compat/local-pg.ts` içinde `globalThis.fetch` yaması ve tembel (`lazy`) PGlite başlatması eklenerek sunucu yeniden başlatma sonrası `/api/belgeler/hesap/oturum` ucunun `available: false` dönme hatası giderildi.
- Derleme çakışmasına yol açan `src/instrumentation.ts` kalıcı olarak kaldırıldı.

### Değiştirilen
- `PROJECT.md` ve `MIGRATION.md`, tek-kopya SHA-256 doğrulamalı varlık sunumu ve geri entegrasyon ayrıntılarıyla güncellendi. Uygulama arayüzü ve 3B özellikler değiştirilmedi.

---

## [0.1.0-baseline] - 2026-12-18

Ana mühendislik portalından (`smitelagwar/muhendislik-site`, commit `c308961b9d062b8c9453272ed9ab9508417145cc`) Google AI Studio ortamına taşınan ilk çalışan başlangıç sürümü.

### Eklenen / Taşınan
- `src/app/sanal-tur/`, `src/app/api/sanal-tur/`, `src/lib/canli-tur/` ve `tests/canli-tur/` (52/52 kaynak dosya) orijinal yolları ve dosya adlarıyla birebir taşındı.
- 3B sahne, doku, kat planı, 28 galeri görseli ve lisans dosyaları (`rooms.json`, `MODELS.txt`, `LICENSE-2.0.txt` + 52 ikili varlık için sabit commit kaynaklı SHA-256 doğrulamalı tek-kopya önbellek sunucusu) aktarıldı; `/selvi/*` ve `/selvi-8ee10db5/*` yolları korundu, manifestteki 69/69 SHA-256 özeti doğrulandı.
- Hesap altyapısının Sanal Tur ve Canlı Tur tarafından kullanılan modülleri (`src/components/belge-hesap/`, `src/lib/belge-hesap/`, `src/app/api/belgeler/hesap/[action]/route.ts`) ve `010`/`012`/`013` SQL geçişleri eklendi.
- `scripts/check-selvi-tour.mjs`, `scripts/check-selvi-editor.ts` ve `tests/canli-tur/` test takımı aktarıldı (37/37 test geçti).

### Uyumluluk
- AI Studio için izole uyumluluk katmanı (`src/lib/aistudio-compat/`) eklendi: `DATABASE_URL` yokken PGlite üzerinde gerçek `010`/`012`/`013` şemalarını çalıştırır; ters proxy / HTTPS iframe altında `__Host-belge-account` (`SameSite=None; Secure; Partitioned`) çerezi ve aynı-kaynak doğrulamasını uyumlu hale getirir.
- Ana sayfa (`src/app/page.tsx`) doğrudan Sanal Tur'u açacak şekilde bağlandı; `/sanal-tur`, `/sanal-tur/canli` ve `/sanal-tur/katil` yolları korundu.
