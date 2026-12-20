import { englishDateText, ethiopianDateText, type LetterLanguage } from '@blp/shared';
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

/** Finds backend/assets in development, tests and the Docker image (/app/assets). */
function assetsDir(): string {
  const candidates = [
    process.env.ASSETS_DIR,
    path.resolve(__dirname, '../../../assets'),
    path.resolve(__dirname, '../assets'),
    path.resolve(process.cwd(), 'assets'),
    path.resolve(process.cwd(), 'backend/assets'),
  ].filter(Boolean) as string[];
  const found = candidates.find((d) => fs.existsSync(path.join(d, 'fonts', 'NotoSans-Regular.ttf')));
  if (!found) throw new Error('Letter fonts not found. Set ASSETS_DIR to the folder that holds fonts/.');
  return found;
}

let fontCache: Record<string, Buffer> | null = null;
function fonts() {
  if (fontCache) return fontCache;
  const dir = path.join(assetsDir(), 'fonts');
  fontCache = {
    L: fs.readFileSync(path.join(dir, 'NotoSans-Regular.ttf')),
    LB: fs.readFileSync(path.join(dir, 'NotoSans-Bold.ttf')),
    E: fs.readFileSync(path.join(dir, 'NotoSansEthiopic-Regular.ttf')),
    EB: fs.readFileSync(path.join(dir, 'NotoSansEthiopic-Bold.ttf')),
  };
  return fontCache;
}

export interface LetterPdfInput {
  draft: boolean;
  /** Big diagonal word on every page. Drafts get DRAFT; the settings preview gets SAMPLE. */
  mark?: 'DRAFT' | 'SAMPLE' | null;
  language: LetterLanguage;
  bank: { name: string; primaryColor: string; accentColor: string; logo?: Buffer | null };
  unitName?: string | null;
  letterhead?: { image: Buffer; top: number } | null;
  memoNumber?: string | null;
  letterDate: string;
  theirRef?: string | null;
  recipientName: string;
  recipientTitle?: string | null;
  recipientOrg?: string | null;
  recipientAddress?: string | null;
  subject: string;
  body: string;
  cc?: string | null;
  enclosures?: string | null;
  closing: string;
  signerName: string;
  signerTitle?: string | null;
  signature?: Buffer | null;
  stamp?: Buffer | null;
  verify?: { url: string; code: string } | null;
}

const WORDS = {
  en: {
    ref: 'Ref:',
    date: 'Date:',
    yourRef: 'Your ref:',
    to: 'To:',
    subject: 'Subject:',
    cc: 'cc:',
    encl: 'Enclosures:',
    pending: 'Given when signed',
    verify: 'Check that this letter is genuine:',
    code: 'Code',
    page: 'Page',
    of: 'of',
    draft: 'DRAFT: not valid until signed',
    sigHere: 'Signature and stamp are added when the letter is signed',
  },
  am: {
    ref: 'ቁጥር፡',
    date: 'ቀን፡',
    yourRef: 'የእርስዎ ቁጥር፡',
    to: 'ለ፡',
    subject: 'ጉዳዩ፡',
    cc: 'ግልባጭ፡',
    encl: 'አባሪ፡',
    pending: 'ሲፈረም ይሰጣል',
    verify: 'የደብዳቤውን ትክክለኛነት ያረጋግጡ፡',
    code: 'ኮድ',
    page: 'ገጽ',
    of: '/',
    draft: 'ረቂቅ፡ ሳይፈረም አያገለግልም',
    sigHere: 'ፊርማና ማኅተም ሲፈረም ይጨመራል',
  },
};

const isEthiopic = (cp: number) => (cp >= 0x1200 && cp <= 0x139f) || (cp >= 0x2d80 && cp <= 0x2ddf) || (cp >= 0xab00 && cp <= 0xab2f);

type Run = { k: 'L' | 'E'; t: string };

/** Split text into runs of Ethiopic and Latin so each run uses a font that has its letters. Spaces go with Latin. */
function runs(text: string, latinHas: (cp: number) => boolean): Run[] {
  const out: Run[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    let k: 'L' | 'E';
    if (isEthiopic(cp)) k = 'E';
    else if (latinHas(cp)) k = 'L';
    else continue; // emoji and other scripts the letter fonts cannot print
    const last = out[out.length - 1];
    if (last && last.k === k) last.t += ch;
    else out.push({ k, t: ch });
  }
  return out;
}

export async function renderLetterPdf(input: LetterPdfInput): Promise<Buffer> {
  const f = fonts();
  const W = WORDS[input.language];
  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const LEFT = 62;
  const RIGHT = 62;
  const BOTTOM = 92;
  const CONTENT_W = PAGE_W - LEFT - RIGHT;
  const firstTop = input.letterhead ? input.letterhead.top : 122;
  const nextTop = input.letterhead ? input.letterhead.top : 64;

  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: firstTop, bottom: BOTTOM, left: LEFT, right: RIGHT },
    bufferPages: true,
    font: null as any, // no built-in Helvetica: our own fonts are registered below
    info: { Title: input.subject, Author: input.signerName, Creator: 'Bank Leadership Platform' },
  });
  doc.registerFont('L', f.L);
  doc.registerFont('LB', f.LB);
  doc.registerFont('E', f.E);
  doc.registerFont('EB', f.EB);
  doc.font('L');
  const latinFont = (doc as any)._font.font;
  const latinHas = (cp: number) => cp === 10 || cp === 9 || latinFont.hasGlyphForCodePoint(cp);

  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const drawLetterhead = () => {
    if (input.letterhead) {
      try {
        doc.image(input.letterhead.image, 0, 0, { width: PAGE_W, height: PAGE_H });
      } catch {
        /* unreadable letterhead: print without it */
      }
    }
  };
  drawLetterhead();
  doc.on('pageAdded', () => {
    doc.page.margins.top = nextTop;
    drawLetterhead();
    doc.x = LEFT;
    doc.y = nextTop;
  });

  /** Write text that may mix Amharic and English. */
  const write = (
    text: string,
    o: {
      bold?: boolean;
      size?: number;
      color?: string;
      x?: number;
      y?: number;
      width?: number;
      align?: 'left' | 'right' | 'justify' | 'center';
      underline?: boolean;
      lineGap?: number;
    } = {},
  ) => {
    const parts = runs(text, latinHas);
    if (!parts.length) parts.push({ k: 'L', t: ' ' });
    doc.fillColor(o.color ?? '#1A1A1A').fontSize(o.size ?? 11);
    parts.forEach((r, i) => {
      doc.font(o.bold ? `${r.k}B` : r.k);
      const opts = {
        width: o.width ?? CONTENT_W,
        align: o.align ?? 'left',
        continued: i < parts.length - 1,
        underline: o.underline,
        lineGap: o.lineGap ?? 2,
      } as const;
      if (i === 0 && o.x !== undefined) doc.text(r.t, o.x, o.y ?? doc.y, opts);
      else doc.text(r.t, opts);
    });
  };

  /** One right-aligned line of mixed text: measured run by run, because pdfkit aligns each run on its own. */
  const writeRight = (text: string, o: { y: number; size?: number; color?: string }) => {
    const parts = runs(text, latinHas);
    const size = o.size ?? 10;
    doc.fontSize(size);
    const widths = parts.map((r) => doc.font(r.k).widthOfString(r.t));
    let x = PAGE_W - RIGHT - widths.reduce((a, b) => a + b, 0);
    doc.fillColor(o.color ?? '#1A1A1A');
    parts.forEach((r, i) => {
      doc.font(r.k).text(r.t, x, o.y, { lineBreak: false });
      x += widths[i];
    });
    doc.x = LEFT;
    doc.y = o.y + doc.currentLineHeight(true) + 2;
  };

  // ---- Header (generated, when no letterhead was uploaded) ----
  if (!input.letterhead) {
    let textX = LEFT;
    if (input.bank.logo) {
      try {
        doc.image(input.bank.logo, LEFT, 34, { fit: [120, 50], valign: 'center' });
        textX = LEFT + 132;
      } catch {
        /* logo in a format PDF cannot embed (e.g. WebP): name only */
      }
    }
    write(input.bank.name, { x: textX, y: 40, bold: true, size: 16, color: input.bank.primaryColor, width: PAGE_W - RIGHT - textX });
    if (input.unitName) write(input.unitName, { x: textX, y: 64, size: 10, color: '#555555', width: PAGE_W - RIGHT - textX });
    doc.rect(LEFT, 94, CONTENT_W, 2).fill(input.bank.primaryColor);
    doc.rect(LEFT, 98, 70, 2).fill(input.bank.accentColor);
  }

  // ---- Reference and date (right) ----
  const date = input.language === 'am' ? ethiopianDateText(input.letterDate) : englishDateText(input.letterDate);
  let y = firstTop;
  writeRight(`${W.ref} ${input.memoNumber ?? W.pending}`, { y, color: input.memoNumber ? '#1A1A1A' : '#888888' });
  writeRight(`${W.date} ${date}`, { y: doc.y });
  if (input.theirRef) writeRight(`${W.yourRef} ${input.theirRef.slice(0, 60)}`, { y: doc.y });

  // ---- Recipient ----
  y = doc.y + 18;
  write(`${W.to} ${input.recipientName}`, { x: LEFT, y, bold: true });
  for (const line of [input.recipientTitle, input.recipientOrg, ...(input.recipientAddress ?? '').split('\n')]) {
    if (line && line.trim()) write(line.trim());
  }

  // ---- Subject ----
  doc.moveDown(1.1);
  write(`${W.subject} ${input.subject}`, { x: LEFT, y: doc.y, bold: true, underline: true });
  doc.moveDown(0.8);

  // ---- Body ----
  const align = input.language === 'en' ? 'justify' : 'left';
  const paragraphs = input.body.replace(/\r\n/g, '\n').split('\n');
  for (const p of paragraphs) {
    if (!p.trim()) {
      doc.moveDown(0.5);
      continue;
    }
    write(p, { x: LEFT, y: doc.y, align, lineGap: 3.5 });
    doc.moveDown(0.25);
  }

  // ---- Closing, signature and stamp (kept together) ----
  doc.moveDown(0.9);
  if (doc.y + 165 > PAGE_H - BOTTOM) doc.addPage();
  write(input.closing, { x: LEFT, y: doc.y });
  const sigY = doc.y + 6;
  if (input.draft) {
    doc.save().dash(3, { space: 3 }).lineWidth(0.7).strokeColor('#AAAAAA').rect(LEFT, sigY, 230, 58).stroke().restore();
    write(W.sigHere, { x: LEFT + 10, y: sigY + 20, width: 210, size: 8.5, color: '#888888' });
  } else {
    if (input.signature) doc.image(input.signature, LEFT, sigY, { fit: [160, 62], valign: 'center' });
    if (input.stamp) doc.image(input.stamp, LEFT + 112, sigY - 22, { fit: [104, 104], align: 'center', valign: 'center' });
  }
  doc.y = sigY + 68;
  write(input.signerName, { x: LEFT, y: doc.y, bold: true });
  if (input.signerTitle) write(input.signerTitle, { size: 10.5, color: '#333333' });

  // ---- Copies and enclosures ----
  const list = (label: string, text?: string | null) => {
    const items = (text ?? '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!items.length) return;
    doc.moveDown(0.9);
    write(label, { x: LEFT, y: doc.y, bold: true, size: 10 });
    for (const it of items) write(`- ${it}`, { size: 10 });
  };
  list(W.encl, input.enclosures);
  list(W.cc, input.cc);

  // ---- Footer and draft mark on every page ----
  const qr = input.verify ? await QRCode.toBuffer(input.verify.url, { margin: 1, width: 220, errorCorrectionLevel: 'M' }) : null;
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const keep = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const fy = PAGE_H - 62;
    doc.rect(LEFT, fy, CONTENT_W, 0.6).fill('#CCCCCC');
    const mark = input.mark ?? (input.draft ? 'DRAFT' : null);
    if (mark) {
      doc.save();
      doc.rotate(-35, { origin: [PAGE_W / 2, PAGE_H / 2] });
      doc
        .font('LB')
        .fontSize(110)
        .fillColor('#000000', 0.06)
        .text(mark, 0, PAGE_H / 2 - 70, { width: PAGE_W, align: 'center', lineBreak: false });
      doc.restore();
      doc.fillOpacity(1);
    }
    if (input.draft || mark === 'SAMPLE') {
      write(mark === 'SAMPLE' ? 'SAMPLE: shows how your letters will look. Not a real letter.' : W.draft, {
        x: LEFT,
        y: fy + 10,
        size: 8.5,
        color: '#B00020',
        width: CONTENT_W - 60,
      });
    } else if (input.verify && qr) {
      doc.image(qr, PAGE_W - RIGHT - 46, fy + 6, { width: 46, height: 46 });
      write(W.verify, { x: LEFT, y: fy + 9, size: 8, color: '#555555', width: CONTENT_W - 60 });
      write(input.verify.url, { size: 8, color: input.bank.primaryColor, width: CONTENT_W - 60 });
      write(`${W.code}: ${input.verify.code}`, { size: 8, color: '#555555', width: CONTENT_W - 60 });
    }
    if (range.count > 1) {
      write(`${W.page} ${i - range.start + 1} ${W.of} ${range.count}`, {
        x: LEFT,
        y: PAGE_H - 22,
        size: 8,
        color: '#888888',
        width: CONTENT_W,
        align: 'center',
      });
    }
    doc.page.margins.bottom = keep;
  }

  doc.end();
  return done;
}
