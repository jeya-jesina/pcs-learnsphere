import * as XLSX from 'xlsx';

function ensureExtension(filename, ext) {
  const clean = String(filename || 'export').replace(/\.(xlsx|xls|csv|pdf)$/i, '');
  return `${clean}${ext}`;
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * Parse a CSV string into table headers and data rows using SheetJS.
 */
export function parseCsvToTable(csvText) {
  const workbook = XLSX.read(String(csvText || ''), { type: 'string' });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) return { headers: [], rows: [] };
  const matrix = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheet], {
    header: 1,
    defval: '',
    blankrows: false,
  });
  if (matrix.length === 0) return { headers: [], rows: [] };
  const headers = matrix[0].map((cell) => String(cell ?? ''));
  const rows = matrix.slice(1).map((row) => headers.map((_, i) => row[i] ?? ''));
  return { headers, rows };
}

/**
 * Export tabular data as an .xlsx Excel workbook.
 */
export function downloadTableAsExcel({ headers, rows, sheetName = 'Report', filename }) {
  const safeHeaders = headers.map((h) => String(h ?? ''));
  const safeRows = rows.map((row) => safeHeaders.map((_, i) => row[i] ?? ''));

  const worksheet = XLSX.utils.aoa_to_sheet([safeHeaders, ...safeRows]);
  worksheet['!cols'] = safeHeaders.map((header, colIdx) => {
    const maxLen = Math.max(
      header.length,
      ...safeRows.map((row) => String(row[colIdx] ?? '').length)
    );
    return { wch: Math.min(Math.max(maxLen + 3, 12), 40) };
  });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, ensureExtension(filename, '.xlsx'));
}

function sanitizePdfText(value) {
  return String(value ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u20B9/g, 'INR ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfLiteral(text) {
  return sanitizePdfText(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapTextToWidth(text, maxWidthPt, fontSize, maxLines = 2) {
  const clean = sanitizePdfText(text);
  if (!clean) return [''];

  const approxCharWidth = fontSize * 0.52;
  const maxChars = Math.max(4, Math.floor(maxWidthPt / approxCharWidth));

  if (clean.length <= maxChars) return [clean];

  const words = clean.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length <= maxChars) {
        current = word;
      } else {
        // Hard-break long unbroken tokens like emails or IDs
        let remaining = word;
        while (remaining.length > maxChars && lines.length < maxLines - 1) {
          lines.push(remaining.slice(0, maxChars));
          remaining = remaining.slice(maxChars);
        }
        current = remaining;
      }
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        current = '';
        break;
      }
      current = word;
    }

    if (lines.length >= maxLines) break;
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  if (lines.length === maxLines) {
    const joinedLen = lines.join(' ').length;
    if (joinedLen < clean.length) {
      const last = lines[maxLines - 1];
      lines[maxLines - 1] =
        last.length > maxChars - 3
          ? `${last.slice(0, Math.max(1, maxChars - 3))}...`
          : `${last}...`;
    }
  }

  return lines.slice(0, maxLines);
}

function computeColumnWidths(headers, rows, totalWidth) {
  const sample = rows.slice(0, 120);
  const weights = headers.map((h, colIdx) => {
    const headerLen = sanitizePdfText(h).length;
    const maxRowLen = sample.reduce(
      (max, row) => Math.max(max, sanitizePdfText(row[colIdx] ?? '').length),
      0
    );
    return Math.min(Math.max(headerLen, Math.min(maxRowLen, 32), 4), 34);
  });

  const sumWeights = weights.reduce((acc, w) => acc + w, 0) || 1;
  const minColWidth = Math.min(44, totalWidth / Math.max(headers.length, 1));
  const rawWidths = weights.map((w) => Math.max(minColWidth, (w / sumWeights) * totalWidth));
  const rawSum = rawWidths.reduce((acc, w) => acc + w, 0) || 1;
  return rawWidths.map((w) => (w / rawSum) * totalWidth);
}

/**
 * Generate and download a clean multi-page A4 Landscape PDF table with zero external dependencies.
 */
export function downloadTableAsPdf({
  title = 'Exported Report',
  subtitle = '',
  headers = [],
  rows = [],
  filename,
}) {
  const pageWidth = 842;
  const pageHeight = 595;
  const marginX = 28;
  const topMargin = 28;
  const bottomMargin = 32;
  const usableWidth = pageWidth - marginX * 2;

  const safeHeaders = headers.map((h) => String(h ?? ''));
  const safeRows = rows.map((row) => safeHeaders.map((_, i) => row[i] ?? ''));
  const colWidths = computeColumnWidths(safeHeaders, safeRows, usableWidth);

  const headerFontSize = safeHeaders.length > 10 ? 7 : 8;
  const bodyFontSize = safeHeaders.length > 10 ? 6.8 : 7.5;
  const cellPadX = 4;
  const lineHeight = bodyFontSize + 2.5;
  const headerLineHeight = headerFontSize + 2.5;

  const wrappedHeaders = safeHeaders.map((h, i) =>
    wrapTextToWidth(h, colWidths[i] - cellPadX * 2, headerFontSize, 2)
  );
  const headerMaxLines = Math.max(1, ...wrappedHeaders.map((lines) => lines.length));
  const tableHeaderHeight = headerMaxLines * headerLineHeight + 10;

  const generatedStamp = `Generated: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC  |  Total Records: ${safeRows.length}`;
  const pagesOps = [];

  const drawPageChrome = (ops, isFirstPage) => {
    let cursorY = pageHeight - topMargin;

    ops.push(`0.067 0.082 0.420 rg`);
    ops.push(`BT /F2 ${isFirstPage ? 14 : 11} Tf ${marginX} ${cursorY - 12} Td (${escapePdfLiteral(title)}) Tj ET`);
    cursorY -= isFirstPage ? 20 : 16;

    if (isFirstPage && subtitle) {
      ops.push(`0.361 0.388 0.541 rg`);
      ops.push(`BT /F1 8.5 Tf ${marginX} ${cursorY - 9} Td (${escapePdfLiteral(subtitle)}) Tj ET`);
      cursorY -= 13;
    }

    ops.push(`0.420 0.451 0.565 rg`);
    ops.push(`BT /F1 8 Tf ${marginX} ${cursorY - 8} Td (${escapePdfLiteral(generatedStamp)}) Tj ET`);
    cursorY -= 16;

    // Draw table header bar
    ops.push(`0.067 0.082 0.420 rg`);
    ops.push(`${marginX} ${(cursorY - tableHeaderHeight).toFixed(2)} ${usableWidth.toFixed(2)} ${tableHeaderHeight.toFixed(2)} re f`);

    ops.push(`1 1 1 rg`);
    let colX = marginX;
    wrappedHeaders.forEach((lines, colIdx) => {
      lines.forEach((line, lineIdx) => {
        const textY = cursorY - 6 - headerFontSize - lineIdx * headerLineHeight;
        ops.push(`BT /F2 ${headerFontSize} Tf ${(colX + cellPadX).toFixed(2)} ${textY.toFixed(2)} Td (${escapePdfLiteral(line)}) Tj ET`);
      });
      colX += colWidths[colIdx];
    });

    return cursorY - tableHeaderHeight;
  };

  let currentOps = [];
  let cursorY = drawPageChrome(currentOps, true);

  safeRows.forEach((row, rowIdx) => {
    const wrappedCells = row.map((cell, colIdx) =>
      wrapTextToWidth(cell, colWidths[colIdx] - cellPadX * 2, bodyFontSize, 2)
    );
    const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length));
    const rowHeight = maxLines * lineHeight + 8;

    if (cursorY - rowHeight < bottomMargin + 14) {
      pagesOps.push(currentOps);
      currentOps = [];
      cursorY = drawPageChrome(currentOps, false);
    }

    if (rowIdx % 2 === 1) {
      currentOps.push(`0.965 0.973 0.992 rg`);
      currentOps.push(`${marginX} ${(cursorY - rowHeight).toFixed(2)} ${usableWidth.toFixed(2)} ${rowHeight.toFixed(2)} re f`);
    }

    currentOps.push(`0.090 0.102 0.208 rg`);
    let colX = marginX;
    wrappedCells.forEach((lines, colIdx) => {
      lines.forEach((line, lineIdx) => {
        const textY = cursorY - 4.5 - bodyFontSize - lineIdx * lineHeight;
        currentOps.push(`BT /F1 ${bodyFontSize} Tf ${(colX + cellPadX).toFixed(2)} ${textY.toFixed(2)} Td (${escapePdfLiteral(line)}) Tj ET`);
      });
      colX += colWidths[colIdx];
    });

    currentOps.push(`0.867 0.890 0.973 RG 0.5 w`);
    currentOps.push(`${marginX} ${(cursorY - rowHeight).toFixed(2)} m ${(marginX + usableWidth).toFixed(2)} ${(cursorY - rowHeight).toFixed(2)} l S`);

    cursorY -= rowHeight;
  });

  pagesOps.push(currentOps);

  const totalPages = pagesOps.length;
  const objects = [];
  const pageObjNums = [];

  // 1: Catalog, 2: Pages, 3: Helvetica, 4: Helvetica-Bold
  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(''); // placeholder for Pages object
  objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n`);
  objects.push(`4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`);

  let nextObjNum = 5;
  pagesOps.forEach((ops, idx) => {
    const footerOps = [
      `0.420 0.451 0.565 rg`,
      `BT /F1 8 Tf ${marginX} 16 Td (PCS LearnSphere) Tj ET`,
      `BT /F1 8 Tf ${pageWidth - marginX - 58} 16 Td (Page ${idx + 1} of ${totalPages}) Tj ET`,
    ];
    const streamContent = [...ops, ...footerOps].join('\n');
    const contentObjNum = nextObjNum++;
    const pageObjNum = nextObjNum++;

    objects.push(
      `${contentObjNum} 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`
    );
    objects.push(
      `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`
    );
    pageObjNums.push(pageObjNum);
  });

  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>\nendobj\n`;

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((obj) => {
    offsets.push(pdf.length);
    pdf += obj;
  });

  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i += 1) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }

  triggerBlobDownload(new Blob([bytes], { type: 'application/pdf' }), ensureExtension(filename, '.pdf'));
}
