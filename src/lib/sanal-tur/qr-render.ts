import QRCode from "qrcode";

export type QrMatrix = {
  size: number;
  modules: Uint8Array;
};

export function createQrMatrix(text: string): QrMatrix {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("QR kodu üretmek için geçerli bir bağlantı gerekli.");
  }
  const qr = QRCode.create(trimmed, { errorCorrectionLevel: "M" });
  return {
    size: qr.modules.size,
    modules: Uint8Array.from(qr.modules.data),
  };
}

/**
 * Generates an infinite-resolution, standards-compliant vector QR SVG with a 4-module quiet zone.
 * Works identically in Node.js (tests/SSR) and browsers (live display & SVG download).
 */
export function generateQrSvg(
  text: string,
  options?: {
    darkColor?: string;
    lightColor?: string;
    quietZone?: number;
    title?: string;
  },
): string {
  const { size, modules } = createQrMatrix(text);
  const darkColor = options?.darkColor ?? "#141311";
  const lightColor = options?.lightColor ?? "#ffffff";
  const quiet = options?.quietZone ?? 4;
  const total = size + quiet * 2;

  const commands: string[] = [];
  for (let y = 0; y < size; y++) {
    let runStart = -1;
    for (let x = 0; x <= size; x++) {
      const filled = x < size && modules[y * size + x] === 1;
      if (filled && runStart === -1) {
        runStart = x;
      } else if (!filled && runStart !== -1) {
        const runLen = x - runStart;
        commands.push(`M${runStart + quiet} ${y + quiet}h${runLen}v1h-${runLen}z`);
        runStart = -1;
      }
    }
  }

  const safeTitle = (options?.title ?? "3B Sanal Tur QR Kodu")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" role="img" aria-label="${safeTitle}" shape-rendering="crispEdges">`,
    `<title>${safeTitle}</title>`,
    `<rect width="${total}" height="${total}" fill="${lightColor}"/>`,
    `<path d="${commands.join("")}" fill="${darkColor}"/>`,
    `</svg>`,
  ].join("");
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

/**
 * Renders a high-resolution (1200x1500) printable architectural QR presentation card on Canvas 2D.
 * Ideal for site boards, printed floor plans, client PDFs, and WhatsApp/Instagram sharing.
 */
export async function renderArchitecturalQrCardPng(options: {
  url: string;
  projectTitle: string;
  subtitle: string;
  shortUrl: string;
  previewImageSrc: string;
  brandLabel?: string;
  note?: string;
}): Promise<Blob> {
  const W = 1200;
  const H = 1500;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Tuval oluşturulamadı.");

  // Warm architectural paper canvas
  ctx.fillStyle = "#f5f1e8";
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural outer hairline
  ctx.strokeStyle = "rgba(23, 21, 18, 0.12)";
  ctx.lineWidth = 2;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  // Top photographic hero (16:10 crop)
  const imgX = 64;
  const imgY = 64;
  const imgW = W - 128;
  const imgH = 620;

  ctx.save();
  drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 24);
  ctx.clip();

  const img = await loadImage(options.previewImageSrc);
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const scale = Math.max(imgW / img.naturalWidth, imgH / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    ctx.drawImage(
      img,
      imgX + (imgW - drawW) / 2,
      imgY + (imgH - drawH) / 2,
      drawW,
      drawH,
    );
  } else {
    ctx.fillStyle = "#23211d";
    ctx.fillRect(imgX, imgY, imgW, imgH);
  }

  // Soft bottom vignette for quiet contrast on image edge
  const grad = ctx.createLinearGradient(0, imgY + imgH - 160, 0, imgY + imgH);
  grad.addColorStop(0, "rgba(20, 18, 15, 0)");
  grad.addColorStop(1, "rgba(20, 18, 15, 0.45)");
  ctx.fillStyle = grad;
  ctx.fillRect(imgX, imgY + imgH - 160, imgW, 160);
  ctx.restore();

  // Middle editorial text & QR split
  const contentY = imgY + imgH + 68;

  ctx.fillStyle = "#6c655b";
  ctx.font = '600 22px "IBM Plex Sans", system-ui, -apple-system, sans-serif';
  ctx.fillText(
    (options.brandLabel ?? "İNŞA BLOG · 3B SANAL TUR").toLocaleUpperCase("tr-TR"),
    72,
    contentY,
  );

  ctx.fillStyle = "#171512";
  ctx.font = '600 58px Georgia, "Times New Roman", serif';
  ctx.fillText(options.projectTitle, 72, contentY + 72, 620);

  ctx.fillStyle = "#48423a";
  ctx.font = '500 30px "IBM Plex Sans", system-ui, -apple-system, sans-serif';
  ctx.fillText(options.subtitle, 72, contentY + 126, 620);

  // Subtle horizontal divider on left column
  ctx.strokeStyle = "rgba(23, 21, 18, 0.14)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, contentY + 174);
  ctx.lineTo(660, contentY + 174);
  ctx.stroke();

  const cleanNote = (options.note ?? "").trim();
  if (cleanNote) {
    ctx.fillStyle = "#24201b";
    ctx.font = '500 26px "IBM Plex Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText(cleanNote.slice(0, 48), 72, contentY + 226, 588);
    if (cleanNote.length > 48) {
      ctx.fillText(cleanNote.slice(48, 96), 72, contentY + 262, 588);
    }
    ctx.fillStyle = "#5a534a";
    ctx.font = '400 23px "IBM Plex Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText(
      "Telefon kamerasıyla QR kodu okutup doğrudan açın.",
      72,
      contentY + (cleanNote.length > 48 ? 316 : 284),
      588,
    );
  } else {
    ctx.fillStyle = "#3f3a33";
    ctx.font = '400 26px "IBM Plex Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText("Telefon kamerasıyla QR kodu okutarak", 72, contentY + 230);
    ctx.fillText("odaları 3 boyutlu olarak tarayıcıda", 72, contentY + 268);
    ctx.fillText("anında gezebilirsiniz.", 72, contentY + 306);
  }

  // Crisp pure-white QR card on the right
  const qrCardSize = 420;
  const qrCardX = W - 72 - qrCardSize;
  const qrCardY = contentY - 12;

  ctx.save();
  ctx.fillStyle = "#ffffff";
  drawRoundedRect(ctx, qrCardX, qrCardY, qrCardSize, qrCardSize, 24);
  ctx.fill();
  ctx.strokeStyle = "rgba(23, 21, 18, 0.12)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  const matrix = createQrMatrix(options.url);
  const quiet = 4;
  const totalCells = matrix.size + quiet * 2;
  const innerPad = 24;
  const drawArea = qrCardSize - innerPad * 2;
  const cellPx = drawArea / totalCells;
  const qrOriginX = qrCardX + innerPad;
  const qrOriginY = qrCardY + innerPad;

  ctx.fillStyle = "#141311";
  for (let y = 0; y < matrix.size; y++) {
    for (let x = 0; x < matrix.size; x++) {
      if (matrix.modules[y * matrix.size + x] === 1) {
        const rx = Math.floor(qrOriginX + (x + quiet) * cellPx);
        const ry = Math.floor(qrOriginY + (y + quiet) * cellPx);
        const rw = Math.ceil(qrOriginX + (x + quiet + 1) * cellPx) - rx;
        const rh = Math.ceil(qrOriginY + (y + quiet + 1) * cellPx) - ry;
        ctx.fillRect(rx, ry, rw, rh);
      }
    }
  }

  // Footer canonical URL bar
  const footerY = H - 96;
  ctx.strokeStyle = "rgba(23, 21, 18, 0.12)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, footerY - 56);
  ctx.lineTo(W - 72, footerY - 56);
  ctx.stroke();

  ctx.fillStyle = "#5c554c";
  ctx.font = '500 23px "IBM Plex Mono", ui-monospace, SFMono-Regular, monospace';
  const truncatedUrl =
    options.shortUrl.length > 62
      ? `${options.shortUrl.slice(0, 61)}…`
      : options.shortUrl;
  ctx.fillText(truncatedUrl, 72, footerY, W - 144);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG sunum kartı oluşturulamadı."));
    }, "image/png");
  });
}
