"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search, Undo2, X } from "lucide-react";
import type { Tour } from "./tour";
import { items, type Piece } from "./layout-data";
import {
  CATALOG_CATEGORIES,
  filterCatalogPieces,
  formatPieceDimsCm,
  type CatalogCategoryId,
} from "@/lib/sanal-tur/fps-builder";
import styles from "./fps-builder.module.css";

// One 13 × 13 atlas rendered with the tour's own materials and geometry.
function modelKey(p: Piece) {
  const [x, y, z] = p.size.map((n) => Math.round(n * 50));
  return [p.label, Math.max(x, y), Math.min(x, y), z].join("-");
}

const thumbnails = new Map(
  [...new Set(items.map(modelKey))].map((key, i) => [key, i]),
);

export function Library({
  editor,
  unit,
  initialCategory = "all",
  onAdd,
  onAfterPick,
}: {
  editor: Tour["editor"];
  unit: number;
  initialCategory?: CatalogCategoryId;
  onAdd?: (id: string) => void;
  onAfterPick?: () => void;
}) {
  const [category, setCategory] = useState<CatalogCategoryId>(initialCategory);
  const [text, setText] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const isDesktopFine =
      typeof window !== "undefined" &&
      window.innerWidth >= 768 &&
      (window.matchMedia?.("(pointer: fine)").matches ?? true);
    if (isDesktopFine) {
      searchInputRef.current?.focus();
    }
  }, []);

  const choices = useMemo(() => {
    const models = new Map<string, Piece>();
    // Prefer current apartment's geometry to avoid extra zone downloads when possible
    for (const p of [...items].sort(
      (a, b) => Number(b.unit === unit) - Number(a.unit === unit),
    )) {
      const key = modelKey(p);
      if (!models.has(key)) models.set(key, p);
    }
    return [...models.values()].sort((a, b) =>
      a.label.localeCompare(b.label, "tr"),
    );
  }, [unit]);

  const trashItems = editor.trash();
  const isTrash = category === "removed";
  const shown = useMemo(
    () =>
      filterCatalogPieces(
        isTrash ? trashItems : choices,
        category,
        text,
      ),
    [isTrash, trashItems, choices, category, text],
  );

  return (
    <aside
      className={styles.catalogDrawer}
      aria-label="Eşya kataloğu"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") editor.openLibrary();
      }}
    >
      <div className={styles.catalogHandle} aria-hidden="true" />
      <header className={styles.catalogHeader}>
        <div>
          <small>DAİRE {unit} · KATALOG</small>
          <h2>Eşya Ekle</h2>
        </div>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={editor.openLibrary}
          aria-label="Kataloğu kapat"
        >
          <X size={16} />
        </button>
      </header>

      <label className={styles.catalogSearch}>
        <Search aria-hidden="true" />
        <input
          ref={searchInputRef}
          type="text"
          role="searchbox"
          aria-label="Eşya ara"
          placeholder="Koltuk, masa, dolap, lamba ara..."
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {text && (
          <button
            type="button"
            className={styles.clearSearch}
            aria-label="Aramayı temizle"
            onClick={() => setText("")}
          >
            <X size={14} />
          </button>
        )}
      </label>

      <nav className={styles.catalogTabs} aria-label="Eşya kategorileri">
        {CATALOG_CATEGORIES.map((cat) => {
          const isRemovedTab = cat.id === "removed";
          const label =
            isRemovedTab && trashItems.length > 0
              ? `${cat.label} (${trashItems.length})`
              : cat.label;
          return (
            <button
              key={cat.id}
              type="button"
              className={styles.catTab}
              aria-pressed={category === cat.id}
              onClick={() => setCategory(cat.id)}
            >
              {label}
            </button>
          );
        })}
      </nav>

      <section className={styles.catalogGrid}>
        {shown.map((p) => {
          const idx = thumbnails.get(modelKey(p)) ?? 0;
          const bx = ((idx % 13) * 100) / 12;
          const by = (Math.floor(idx / 13) * 100) / 12;
          return (
            <button
              key={p.id}
              type="button"
              data-testid="catalog-card"
              className={styles.catalogCard}
              onClick={() => {
                if (isTrash) {
                  editor.restore(p.id);
                  editor.openLibrary();
                } else {
                  if (onAdd) onAdd(p.id);
                  else void editor.add(p.id);
                  onAfterPick?.();
                }
              }}
              aria-label={`${p.label} ${isTrash ? "geri getir" : "ekle"}`}
            >
              <i
                className={styles.catalogThumb}
                aria-hidden="true"
                style={{ backgroundPosition: `${bx}% ${by}%` }}
              />
              <span className={styles.catalogCardTitle}>{p.label}</span>
              <span className={styles.catalogCardMeta}>
                <span>{formatPieceDimsCm(p.size)}</span>
                <span className={styles.catalogCardAction}>
                  {isTrash ? <Undo2 size={12} /> : <Plus size={12} />}
                </span>
              </span>
            </button>
          );
        })}
        {!shown.length && (
          <p className={styles.catalogEmpty}>
            {isTrash
              ? "Bu dairede silinen eşya yok."
              : "Aramanızla eşleşen eşya bulunamadı."}
          </p>
        )}
      </section>

      <footer className={styles.catalogFooter}>
        <span>
          {shown.length} {isTrash ? "silinen eşya" : "model"}
        </span>
        <span>{isTrash ? "Geri getirmek için tıkla" : "Eline almak için tıkla"}</span>
      </footer>
    </aside>
  );
}
