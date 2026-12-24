/**
 * Real-world Turkish market catalog for parametric cabinets & appliances.
 * Dimensions (cm) are grounded in models actively sold in Turkey
 * (Arçelik, Beko, Bosch, Siemens, Vestel, DemirDöküm, IKEA PAX/METOD,
 * and standard Turkish architectural carpentry modules).
 */

export type CatalogCategory = "cabinet" | "fridge" | "appliance";

export type MountKind = "floor" | "wall";

export type DoorStyle = "hinged" | "sliding";

export type CabinetFinishId =
  | "matte-white"
  | "cashmere"
  | "natural-oak"
  | "walnut"
  | "anthracite"
  | "sage";

export type ApplianceFinishId = "inox" | "white" | "black-glass";

export type FinishId = CabinetFinishId | ApplianceFinishId;

export type CabinetPresetKind =
  | "vestiyer"
  | "gardirop"
  | "mutfak-alt"
  | "mutfak-ust"
  | "mutfak-boy"
  | "kiler-camasir"
  | "tv-unitesi"
  | "ozel-kutu"
  | "fridge-combi"
  | "fridge-french"
  | "built-in-oven"
  | "built-in-set"
  | "dishwasher"
  | "washer"
  | "dryer"
  | "washer-dryer-tower"
  | "combi-boiler"
  | "ac-indoor";

export type DimensionRange = {
  min: number;
  max: number;
  step: number;
};

export type CatalogPreset = {
  id: string;
  kind: CabinetPresetKind;
  category: CatalogCategory;
  name: string;
  shortName: string;
  brandNote: string;
  mount: MountKind;
  /** Default dimensions in centimeters */
  widthCm: number;
  depthCm: number;
  heightCm: number;
  /** Default elevation from finished floor in cm (0 for floor-standing) */
  elevationCm: number;
  /** Allowed customization ranges in cm */
  widthRange: DimensionRange;
  depthRange: DimensionRange;
  heightRange: DimensionRange;
  elevationRange?: DimensionRange;
  /** Whether the user can toggle hinged vs sliding doors */
  supportsSliding?: boolean;
  /** Whether the interior shelves/bays can be inspected via transparent/open doors */
  hasInterior?: boolean;
  /** Recommended front door-swing / usage clearance in cm */
  doorSwingCm: number;
  /** Recommended top ventilation gap in cm (e.g., 5 cm for fridges) */
  ventTopCm: number;
  /** Recommended side clearance per side in cm */
  ventSideCm: number;
  defaultFinish: FinishId;
  defaultDoorStyle?: DoorStyle;
};

export const CABINET_FINISHES: Array<{
  id: CabinetFinishId;
  label: string;
  hex: string;
  interiorHex: string;
  counterHex: string;
  roughness: number;
  woodGrain?: "oak" | "walnut";
}> = [
  {
    id: "cashmere",
    label: "Kaşmir Bej",
    hex: "#d9cfc2",
    interiorHex: "#ebe6dd",
    counterHex: "#ece9e2",
    roughness: 0.56,
  },
  {
    id: "matte-white",
    label: "Mat Beyaz",
    hex: "#f1efe9",
    interiorHex: "#f6f5f2",
    counterHex: "#e6e2da",
    roughness: 0.52,
  },
  {
    id: "natural-oak",
    label: "Doğal Meşe",
    hex: "#c49d72",
    interiorHex: "#e6d8c5",
    counterHex: "#f0ece4",
    roughness: 0.62,
    woodGrain: "oak",
  },
  {
    id: "walnut",
    label: "Ceviz",
    hex: "#6e4e37",
    interiorHex: "#c9b399",
    counterHex: "#e8e3da",
    roughness: 0.58,
    woodGrain: "walnut",
  },
  {
    id: "anthracite",
    label: "Antrasit",
    hex: "#3b4046",
    interiorHex: "#c7cacd",
    counterHex: "#e5e2db",
    roughness: 0.5,
  },
  {
    id: "sage",
    label: "Adaçayı",
    hex: "#8e9d8e",
    interiorHex: "#e8ece6",
    counterHex: "#f1eee7",
    roughness: 0.55,
  },
];

export const APPLIANCE_FINISHES: Array<{
  id: ApplianceFinishId;
  label: string;
  hex: string;
  trimHex: string;
  roughness: number;
  metalness: number;
  brushed?: boolean;
}> = [
  {
    id: "inox",
    label: "İnoks",
    hex: "#aeb5bc",
    trimHex: "#495057",
    roughness: 0.34,
    metalness: 0.32,
    brushed: true,
  },
  {
    id: "white",
    label: "Beyaz",
    hex: "#f1f3f5",
    trimHex: "#adb5bd",
    roughness: 0.28,
    metalness: 0.06,
  },
  {
    id: "black-glass",
    label: "Siyah Cam",
    hex: "#232830",
    trimHex: "#5c6470",
    roughness: 0.16,
    metalness: 0.22,
  },
];

export const TURKISH_CATALOG: CatalogPreset[] = [
  // =========================================================================
  // 1. PARAMETRİK DOLAPLAR (Türkiye Marangoz & Mimari Modül Standartları)
  // =========================================================================
  {
    id: "gardirop",
    kind: "gardirop",
    category: "cabinet",
    name: "Gardırop (Modüler)",
    shortName: "Gardırop",
    brandNote: "TR Standart / PAX uyumlu · Boyuta göre otomatik kapak & raf",
    mount: "floor",
    widthCm: 240,
    depthCm: 60,
    heightCm: 240,
    elevationCm: 0,
    widthRange: { min: 80, max: 400, step: 5 },
    depthRange: { min: 48, max: 72, step: 2 },
    heightRange: { min: 190, max: 272, step: 2 },
    supportsSliding: true,
    hasInterior: true,
    doorSwingCm: 50,
    ventTopCm: 2,
    ventSideCm: 0,
    defaultFinish: "cashmere",
    defaultDoorStyle: "hinged",
  },
  {
    id: "vestiyer",
    kind: "vestiyer",
    category: "cabinet",
    name: "Vestiyer / Portmanto",
    shortName: "Vestiyer",
    brandNote: "Oturma banklı, ayakkabılıklı · Genişledikçe yeni dolap açılır",
    mount: "floor",
    widthCm: 160,
    depthCm: 56,
    heightCm: 240,
    elevationCm: 0,
    widthRange: { min: 70, max: 360, step: 5 },
    depthRange: { min: 35, max: 70, step: 2 },
    heightRange: { min: 185, max: 272, step: 2 },
    supportsSliding: true,
    hasInterior: true,
    doorSwingCm: 48,
    ventTopCm: 2,
    ventSideCm: 0,
    defaultFinish: "natural-oak",
    defaultDoorStyle: "hinged",
  },
  {
    id: "mutfak-alt",
    kind: "mutfak-alt",
    category: "cabinet",
    name: "Mutfak Alt Dolap + Tezgah",
    shortName: "Mutfak Alt",
    brandNote: "TR 90 cm standart (12 baza + 74 gövde + 4 tezgah) · 60'lık akslar",
    mount: "floor",
    widthCm: 180,
    depthCm: 60,
    heightCm: 90,
    elevationCm: 0,
    widthRange: { min: 40, max: 420, step: 5 },
    depthRange: { min: 50, max: 70, step: 2 },
    heightRange: { min: 82, max: 96, step: 1 },
    hasInterior: true,
    doorSwingCm: 55,
    ventTopCm: 0,
    ventSideCm: 0,
    defaultFinish: "matte-white",
  },
  {
    id: "mutfak-ust",
    kind: "mutfak-ust",
    category: "cabinet",
    name: "Mutfak Üst Dolap",
    shortName: "Mutfak Üst",
    brandNote: "TR 34 cm derinlik · Tezgah üstü +148 cm kot",
    mount: "wall",
    widthCm: 180,
    depthCm: 34,
    heightCm: 72,
    elevationCm: 148,
    widthRange: { min: 40, max: 420, step: 5 },
    depthRange: { min: 28, max: 42, step: 2 },
    heightRange: { min: 45, max: 112, step: 2 },
    elevationRange: { min: 135, max: 210, step: 2 },
    hasInterior: true,
    doorSwingCm: 40,
    ventTopCm: 1,
    ventSideCm: 0,
    defaultFinish: "matte-white",
  },
  {
    id: "mutfak-boy",
    kind: "mutfak-boy",
    category: "cabinet",
    name: "Ankastre Fırın Boy Dolabı",
    shortName: "Fırın Boy",
    brandNote: "60'lık fırın + mikrodalga kulesi · Genişleyince kiler eklenir",
    mount: "floor",
    widthCm: 60,
    depthCm: 60,
    heightCm: 230,
    elevationCm: 0,
    widthRange: { min: 60, max: 180, step: 5 },
    depthRange: { min: 56, max: 66, step: 2 },
    heightRange: { min: 200, max: 272, step: 2 },
    hasInterior: true,
    doorSwingCm: 55,
    ventTopCm: 2,
    ventSideCm: 0,
    defaultFinish: "anthracite",
  },
  {
    id: "kiler-camasir",
    kind: "kiler-camasir",
    category: "cabinet",
    name: "Çamaşır / Kurutma Dolabı",
    shortName: "Makine Dolabı",
    brandNote: "Alt/üst 60'lık makine yuvası · Genişleyince süpürge/deterjan bölümü",
    mount: "floor",
    widthCm: 70,
    depthCm: 66,
    heightCm: 235,
    elevationCm: 0,
    widthRange: { min: 64, max: 180, step: 2 },
    depthRange: { min: 60, max: 74, step: 2 },
    heightRange: { min: 185, max: 272, step: 2 },
    hasInterior: true,
    doorSwingCm: 60,
    ventTopCm: 2,
    ventSideCm: 0,
    defaultFinish: "matte-white",
  },
  {
    id: "tv-unitesi",
    kind: "tv-unitesi",
    category: "cabinet",
    name: "TV Ünitesi / Konsol",
    shortName: "TV Ünitesi",
    brandNote: "Genişledikçe bölme artar · 140+ cm'de kitaplık/çıta paneli açılır",
    mount: "floor",
    widthCm: 200,
    depthCm: 42,
    heightCm: 52,
    elevationCm: 0,
    widthRange: { min: 100, max: 360, step: 5 },
    depthRange: { min: 32, max: 56, step: 2 },
    heightRange: { min: 38, max: 245, step: 4 },
    hasInterior: true,
    doorSwingCm: 42,
    ventTopCm: 0,
    ventSideCm: 0,
    defaultFinish: "walnut",
  },
  {
    id: "ozel-kutu",
    kind: "ozel-kutu",
    category: "cabinet",
    name: "Özel Ölçü Dolap / Kutu",
    shortName: "Özel Ölçü",
    brandNote: "Tam serbest ölçü · Her oda ve niş için otomatik raf/kapak",
    mount: "floor",
    widthCm: 120,
    depthCm: 50,
    heightCm: 210,
    elevationCm: 0,
    widthRange: { min: 30, max: 450, step: 5 },
    depthRange: { min: 20, max: 120, step: 2 },
    heightRange: { min: 30, max: 272, step: 2 },
    hasInterior: true,
    doorSwingCm: 45,
    ventTopCm: 1,
    ventSideCm: 0,
    defaultFinish: "cashmere",
  },

  // =========================================================================
  // 2. BUZDOLAPLARI (Türkiye'de Gerçek Satılan Modeller)
  // =========================================================================
  {
    id: "buzdolabi-arcelik-70",
    kind: "fridge-combi",
    category: "fridge",
    name: "Arçelik 270560 / Beko Kombi (70'lik)",
    shortName: "Arçelik 70'lik",
    brandNote: "70 × 74,5 × 192 cm · En yaygın Türk standart kombi No Frost",
    mount: "floor",
    widthCm: 70,
    depthCm: 74.5,
    heightCm: 192,
    elevationCm: 0,
    widthRange: { min: 60, max: 95, step: 1 },
    depthRange: { min: 62, max: 88, step: 1 },
    heightRange: { min: 170, max: 205, step: 1 },
    doorSwingCm: 68,
    ventTopCm: 5,
    ventSideCm: 2,
    defaultFinish: "inox",
  },
  {
    id: "buzdolabi-bosch-75",
    kind: "fridge-combi",
    category: "fridge",
    name: "Bosch KGN76 / Siemens KG76 XL (75'lik)",
    shortName: "Bosch 75'lik XL",
    brandNote: "75 × 80 × 186 cm · Türkiye'nin en çok tercih edilen XL serisi",
    mount: "floor",
    widthCm: 75,
    depthCm: 80,
    heightCm: 186,
    elevationCm: 0,
    widthRange: { min: 65, max: 95, step: 1 },
    depthRange: { min: 65, max: 88, step: 1 },
    heightRange: { min: 172, max: 205, step: 1 },
    doorSwingCm: 72,
    ventTopCm: 5,
    ventSideCm: 2,
    defaultFinish: "inox",
  },
  {
    id: "buzdolabi-arcelik-83",
    kind: "fridge-combi",
    category: "fridge",
    name: "Arçelik 283721 XL Kombi (83'lük)",
    shortName: "Arçelik 83'lük",
    brandNote: "83,2 × 74,7 × 191,5 cm · Geniş gövdeli No Frost kombi",
    mount: "floor",
    widthCm: 83.2,
    depthCm: 74.7,
    heightCm: 191.5,
    elevationCm: 0,
    widthRange: { min: 70, max: 96, step: 1 },
    depthRange: { min: 65, max: 88, step: 1 },
    heightRange: { min: 175, max: 205, step: 1 },
    doorSwingCm: 78,
    ventTopCm: 5,
    ventSideCm: 2,
    defaultFinish: "white",
  },
  {
    id: "buzdolabi-bosch-86",
    kind: "fridge-combi",
    category: "fridge",
    name: "Bosch KGN86 XXL Kombi (86'lık)",
    shortName: "Bosch 86 XXL",
    brandNote: "86 × 81 × 186 cm · Dev XXL gövde (niş genişliğini mutlaka ölçün)",
    mount: "floor",
    widthCm: 86,
    depthCm: 81,
    heightCm: 186,
    elevationCm: 0,
    widthRange: { min: 75, max: 96, step: 1 },
    depthRange: { min: 70, max: 90, step: 1 },
    heightRange: { min: 175, max: 205, step: 1 },
    doorSwingCm: 82,
    ventTopCm: 5,
    ventSideCm: 2,
    defaultFinish: "black-glass",
  },
  {
    id: "buzdolabi-gardirop-91",
    kind: "fridge-french",
    category: "fridge",
    name: "Gardırop Tipi 4 Kapılı (91'lik)",
    shortName: "Gardırop 91'lik",
    brandNote: "91 × 73 × 182 cm · Arçelik / Bosch / Samsung French Door standart",
    mount: "floor",
    widthCm: 91,
    depthCm: 73,
    heightCm: 182,
    elevationCm: 0,
    widthRange: { min: 83, max: 100, step: 1 },
    depthRange: { min: 66, max: 85, step: 1 },
    heightRange: { min: 175, max: 196, step: 1 },
    doorSwingCm: 52,
    ventTopCm: 5,
    ventSideCm: 2.5,
    defaultFinish: "inox",
  },

  // =========================================================================
  // 3. ANKASTRE & BEYAZ EŞYA (Türkiye Gerçek Standart Ölçüleri)
  // =========================================================================
  {
    id: "ankastre-firin",
    kind: "built-in-oven",
    category: "appliance",
    name: "Ankastre Fırın (Arçelik/Bosch 60'lık)",
    shortName: "Ankastre Fırın",
    brandNote: "59,4 × 56,7 × 59,5 cm · Niş: 56×55×59 cm (yerden kot ayarlı)",
    mount: "wall",
    widthCm: 59.4,
    depthCm: 56.7,
    heightCm: 59.5,
    elevationCm: 75,
    widthRange: { min: 55, max: 90, step: 1 },
    depthRange: { min: 52, max: 62, step: 1 },
    heightRange: { min: 45, max: 65, step: 1 },
    elevationRange: { min: 12, max: 140, step: 2 },
    doorSwingCm: 52,
    ventTopCm: 1,
    ventSideCm: 0,
    defaultFinish: "black-glass",
  },
  {
    id: "ankastre-set",
    kind: "built-in-set",
    category: "appliance",
    name: "Ankastre Fırın + Ocak + Davlumbaz",
    shortName: "Ankastre 3'lü",
    brandNote: "60 × 60 × 220 cm · Alt fırın + cam ocak + 65 cm üstte davlumbaz",
    mount: "floor",
    widthCm: 60,
    depthCm: 60,
    heightCm: 220,
    elevationCm: 0,
    widthRange: { min: 60, max: 90, step: 5 },
    depthRange: { min: 56, max: 65, step: 2 },
    heightRange: { min: 200, max: 260, step: 2 },
    doorSwingCm: 55,
    ventTopCm: 2,
    ventSideCm: 0,
    defaultFinish: "black-glass",
  },
  {
    id: "bulasik-60",
    kind: "dishwasher",
    category: "appliance",
    name: "Bulaşık Makinesi 60'lık",
    shortName: "Bulaşık 60",
    brandNote: "59,8 × 60 × 85 cm · Ön kapak açılım payı +62 cm",
    mount: "floor",
    widthCm: 59.8,
    depthCm: 60,
    heightCm: 85,
    elevationCm: 0,
    widthRange: { min: 45, max: 62, step: 1 },
    depthRange: { min: 55, max: 65, step: 1 },
    heightRange: { min: 81.5, max: 87, step: 0.5 },
    doorSwingCm: 62,
    ventTopCm: 0,
    ventSideCm: 0,
    defaultFinish: "inox",
  },
  {
    id: "bulasik-45",
    kind: "dishwasher",
    category: "appliance",
    name: "Bulaşık Makinesi 45'lik (Slim)",
    shortName: "Bulaşık 45",
    brandNote: "44,8 × 60 × 85 cm · Dar mutfaklar için slim model",
    mount: "floor",
    widthCm: 44.8,
    depthCm: 60,
    heightCm: 85,
    elevationCm: 0,
    widthRange: { min: 44, max: 50, step: 1 },
    depthRange: { min: 55, max: 65, step: 1 },
    heightRange: { min: 81.5, max: 87, step: 0.5 },
    doorSwingCm: 62,
    ventTopCm: 0,
    ventSideCm: 0,
    defaultFinish: "white",
  },
  {
    id: "camasir-60",
    kind: "washer",
    category: "appliance",
    name: "Çamaşır Makinesi 9–10 kg",
    shortName: "Çamaşır 60",
    brandNote: "60 × 59 × 84,5 cm · Arçelik / Bosch / Vestel standart",
    mount: "floor",
    widthCm: 60,
    depthCm: 59,
    heightCm: 84.5,
    elevationCm: 0,
    widthRange: { min: 58, max: 62, step: 1 },
    depthRange: { min: 46, max: 66, step: 1 },
    heightRange: { min: 82, max: 86, step: 0.5 },
    doorSwingCm: 52,
    ventTopCm: 1,
    ventSideCm: 1,
    defaultFinish: "white",
  },
  {
    id: "kurutma-60",
    kind: "dryer",
    category: "appliance",
    name: "Kurutma Makinesi 9 kg",
    shortName: "Kurutma 60",
    brandNote: "59,8 × 62 × 84,5 cm · Isı pompalı standart ölçü",
    mount: "floor",
    widthCm: 59.8,
    depthCm: 62,
    heightCm: 84.5,
    elevationCm: 0,
    widthRange: { min: 58, max: 62, step: 1 },
    depthRange: { min: 54, max: 68, step: 1 },
    heightRange: { min: 82, max: 86, step: 0.5 },
    doorSwingCm: 54,
    ventTopCm: 2,
    ventSideCm: 1,
    defaultFinish: "white",
  },
  {
    id: "camasir-kurutma-kule",
    kind: "washer-dryer-tower",
    category: "appliance",
    name: "Çamaşır + Kurutma Kulesi",
    shortName: "Üst Üste Kule",
    brandNote: "60 × 62 × 171 cm · Ara bağlantı aparatlı üst üste montaj",
    mount: "floor",
    widthCm: 60,
    depthCm: 62,
    heightCm: 171,
    elevationCm: 0,
    widthRange: { min: 58, max: 64, step: 1 },
    depthRange: { min: 54, max: 68, step: 1 },
    heightRange: { min: 166, max: 178, step: 1 },
    doorSwingCm: 54,
    ventTopCm: 5,
    ventSideCm: 1,
    defaultFinish: "white",
  },
  {
    id: "kombi-duvar",
    kind: "combi-boiler",
    category: "appliance",
    name: "Yoğuşmalı Kombi (Duvar)",
    shortName: "Kombi",
    brandNote: "42 × 32 × 72 cm · DemirDöküm / Bosch / ECA / Baymak standart",
    mount: "wall",
    widthCm: 42,
    depthCm: 32,
    heightCm: 72,
    elevationCm: 130,
    widthRange: { min: 38, max: 48, step: 1 },
    depthRange: { min: 26, max: 38, step: 1 },
    heightRange: { min: 60, max: 78, step: 1 },
    elevationRange: { min: 100, max: 185, step: 2 },
    doorSwingCm: 35,
    ventTopCm: 20,
    ventSideCm: 5,
    defaultFinish: "white",
  },
  {
    id: "klima-12",
    kind: "ac-indoor",
    category: "appliance",
    name: "Klima İç Ünite 12.000 BTU",
    shortName: "Klima 12K",
    brandNote: "82 × 21 × 29 cm · Oda tipi (tavan/kirişten min 12 cm boşluk)",
    mount: "wall",
    widthCm: 82,
    depthCm: 21,
    heightCm: 29,
    elevationCm: 222,
    widthRange: { min: 75, max: 92, step: 1 },
    depthRange: { min: 18, max: 25, step: 1 },
    heightRange: { min: 25, max: 33, step: 1 },
    elevationRange: { min: 190, max: 245, step: 2 },
    doorSwingCm: 0,
    ventTopCm: 12,
    ventSideCm: 10,
    defaultFinish: "white",
  },
  {
    id: "klima-24",
    kind: "ac-indoor",
    category: "appliance",
    name: "Salon Kliması 18–24.000 BTU",
    shortName: "Klima 24K",
    brandNote: "105 × 24 × 32 cm · Geniş salon iç ünitesi",
    mount: "wall",
    widthCm: 105,
    depthCm: 24,
    heightCm: 32,
    elevationCm: 220,
    widthRange: { min: 94, max: 118, step: 1 },
    depthRange: { min: 20, max: 28, step: 1 },
    heightRange: { min: 28, max: 36, step: 1 },
    elevationRange: { min: 190, max: 242, step: 2 },
    doorSwingCm: 0,
    ventTopCm: 12,
    ventSideCm: 10,
    defaultFinish: "white",
  },
];

export const PRESET_BY_ID = new Map(TURKISH_CATALOG.map((p) => [p.id, p]));

export function getPreset(id: string): CatalogPreset {
  return PRESET_BY_ID.get(id) ?? TURKISH_CATALOG[0];
}
