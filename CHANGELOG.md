# Değişiklik Günlüğü (CHANGELOG)

## [0.1.0-baseline] - 2026-12-18

Ana mühendislik portalından (`smitelagwar/muhendislik-site`, commit `c308961b9d062b8c9453272ed9ab9508417145cc`) Google AI Studio ortamına taşınan ilk çalışan başlangıç sürümü.

### Eklenen / Taşınanlar
- `public/selvi/` (55 dosya) ve `public/selvi-8ee10db5/` (53 dosya) 3B geometri, doku, kat planı, galeri ve lisans dosyaları birebir aktarıldı; manifestteki 69/69 SHA-256 özeti doğrulandı.
- `src/app/sanal-tur/`, `src/app/api/sanal-tur/`, `src/lib/canli-tur/` dosyaları orijinal yolları ve dosya adlarıyla taşındı.
- Hesap altyapısının Sanal Tur ve Canlı Tur tarafından kullanılan modülleri (`src/components/belge-hesap/`, `src/lib/belge-hesap/`, `src/app/api/belgeler/hesap/[action]/route.ts`) ve `010`/`012`/`013` SQL geçişleri eklendi.
- `scripts/check-selvi-tour.mjs`, `scripts/check-selvi-editor.ts` ve `tests/canli-tur/` test takımı aktarıldı.
- AI Studio için izole uyumluluk katmanı (`src/lib/aistudio-compat/`) eklendi: `DATABASE_URL` tanımlı değilken PGlite üzerinde gerçek `010`/`012`/`013` şemalarını çalıştırır; ters proxy / iframe altında oturum çerezi ve aynı-kaynak doğrulamasını uyumlu hale getirir.
- Ana sayfa (`src/app/page.tsx`) doğrudan Sanal Tur'u açacak şekilde bağlandı; `/sanal-tur`, `/sanal-tur/canli` ve `/sanal-tur/katil` yolları korundu.
