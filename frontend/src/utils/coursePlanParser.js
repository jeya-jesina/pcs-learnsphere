import * as XLSX from 'xlsx';

export function createEmptyDayRow(dayNum = 1) {
  return {
    day_number: String(dayNum),
    topic: '',
    subtopics_text: '',
    duration_minutes: '60',
    notes_content: '',
  };
}

function parseDelimitedLine(line, delimiter) {
  if (delimiter === '|') {
    return line.split('|').map((col) => col.trim());
  }
  const cols = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cols.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cols.push(current.trim());
  return cols;
}

export function parseBulkDaysText(rawText, startDay = 1) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const parsed = [];
  let nextDay = startDay;

  lines.forEach((line, index) => {
    const delimiter = line.includes('|') ? '|' : line.includes('\t') ? '\t' : ',';
    const hasDelimiter = line.includes('|') || line.includes('\t') || line.includes(',');
    const cols = hasDelimiter ? parseDelimitedLine(line, delimiter) : [line];

    if (
      index === 0 &&
      /^(day|day_number|day\s*#|sno|sl\.?\s*no)$/i.test(cols[0] || '') &&
      /topic|title|lesson/i.test(cols[1] || '')
    ) {
      return;
    }

    let dayNumber = nextDay;
    let topic = '';
    let subtopics = '';
    let mins = '60';
    let notes = '';

    if (cols.length === 1) {
      topic = cols[0];
    } else if (/^\d+$/.test(cols[0])) {
      dayNumber = Number(cols[0]) || nextDay;
      topic = cols[1] || '';
      subtopics = (cols[2] || '').replace(/;/g, ', ');
      if (cols[3] && /^\d+$/.test(cols[3])) {
        mins = cols[3];
        notes = cols.slice(4).join(', ');
      } else {
        notes = cols.slice(3).join(', ');
      }
    } else {
      topic = cols[0] || '';
      subtopics = (cols[1] || '').replace(/;/g, ', ');
      if (cols[2] && /^\d+$/.test(cols[2])) {
        mins = cols[2];
        notes = cols.slice(3).join(', ');
      } else {
        notes = cols.slice(2).join(', ');
      }
    }

    if (topic.trim()) {
      parsed.push({
        day_number: String(dayNumber),
        topic: topic.trim(),
        subtopics_text: subtopics.trim(),
        duration_minutes: String(Math.max(10, Number(mins) || 60)),
        notes_content: notes.trim(),
      });
      nextDay = dayNumber + 1;
    }
  });

  return parsed;
}

const MODULE_HEADER_RE = /^(module|module\s*name|course|course\s*name|subject|track|topic\s*group)$/i;
const DAY_HEADER_RE = /^(day|day\s*#|day_number|day\s*no|sno|sl\.?\s*no)$/i;
const TOPIC_HEADER_RE = /^(topic|topic\s*name|lesson|lesson\s*name|title|session|session\s*title)$/i;
const SUBTOPICS_HEADER_RE = /^(subtopics|subtopic|subtopics_text|topics|summary|syllabus|details)$/i;
const MINS_HEADER_RE = /^(mins|minutes|duration|duration_minutes|time)$/i;
const NOTES_HEADER_RE = /^(notes|notes_content|note|description|remarks)$/i;

function detectHeaderIndices(cells) {
  const normalized = cells.map((c) => String(c ?? '').trim());
  const map = {
    module: -1,
    day: -1,
    topic: -1,
    subtopics: -1,
    mins: -1,
    notes: -1,
  };

  normalized.forEach((cell, idx) => {
    if (!cell) return;
    if (map.module === -1 && MODULE_HEADER_RE.test(cell)) map.module = idx;
    else if (map.day === -1 && DAY_HEADER_RE.test(cell)) map.day = idx;
    else if (map.topic === -1 && TOPIC_HEADER_RE.test(cell)) map.topic = idx;
    else if (map.subtopics === -1 && SUBTOPICS_HEADER_RE.test(cell)) map.subtopics = idx;
    else if (map.mins === -1 && MINS_HEADER_RE.test(cell)) map.mins = idx;
    else if (map.notes === -1 && NOTES_HEADER_RE.test(cell)) map.notes = idx;
  });

  const isHeaderRow =
    map.topic !== -1 ||
    (map.module !== -1 && (map.day !== -1 || map.subtopics !== -1)) ||
    (map.day !== -1 && normalized.some((c) => /topic|lesson|title/i.test(c)));

  return isHeaderRow ? map : null;
}

function cleanModuleName(raw) {
  return String(raw || '')
    .replace(/^(module|course|subject)\s*[:-]\s*/i, '')
    .trim();
}

function parseMatrixRows(rows, fallbackModuleName = '') {
  const grouped = new Map();
  let currentModule = fallbackModuleName;
  let headerMap = null;

  const pushLesson = (modName, lesson) => {
    const key = modName.trim() || fallbackModuleName || 'General';
    if (!grouped.has(key)) grouped.set(key, []);
    const list = grouped.get(key);
    const resolvedDay = lesson.day_number && /^\d+$/.test(String(lesson.day_number))
      ? String(lesson.day_number)
      : String(list.length + 1);
    list.push({
      ...lesson,
      day_number: resolvedDay,
    });
  };

  rows.forEach((rawRow) => {
    const cells = (rawRow || []).map((c) => String(c ?? '').trim());
    const nonEmpty = cells.filter(Boolean);
    if (nonEmpty.length === 0) return;

    const detectedHeader = detectHeaderIndices(cells);
    if (detectedHeader) {
      headerMap = detectedHeader;
      return;
    }

    if (headerMap) {
      const modVal = headerMap.module !== -1 ? cells[headerMap.module] : '';
      const dayVal = headerMap.day !== -1 ? cells[headerMap.day] : '';
      const topicVal = headerMap.topic !== -1 ? cells[headerMap.topic] : '';
      const subtopicsVal = headerMap.subtopics !== -1 ? cells[headerMap.subtopics] : '';
      const minsVal = headerMap.mins !== -1 ? cells[headerMap.mins] : '';
      const notesVal = headerMap.notes !== -1 ? cells[headerMap.notes] : '';

      // Handle section-header row inside a sheet even after headers were detected
      if (nonEmpty.length === 1 && !/^\d+$/.test(nonEmpty[0]) && (!topicVal || nonEmpty[0] === modVal || nonEmpty[0] === topicVal)) {
        const maybeSection = cleanModuleName(nonEmpty[0]);
        if (maybeSection && !dayVal && !subtopicsVal && !notesVal) {
          currentModule = maybeSection;
          return;
        }
      }

      if (modVal) {
        currentModule = cleanModuleName(modVal);
      }

      if (topicVal) {
        const parsedMins = parseInt(String(minsVal || '').replace(/[^\d]/g, ''), 10);
        pushLesson(currentModule, {
          day_number: dayVal.replace(/[^\d]/g, ''),
          topic: topicVal,
          subtopics_text: subtopicsVal.replace(/;/g, ', '),
          duration_minutes: String(Math.max(10, Number.isFinite(parsedMins) && parsedMins > 0 ? parsedMins : 60)),
          notes_content: notesVal,
        });
      }
      return;
    }

    // No explicit header row yet
    if (nonEmpty.length === 1 && !/^\d+$/.test(nonEmpty[0])) {
      currentModule = cleanModuleName(nonEmpty[0]);
      return;
    }

    // Heuristic positional row: [Module?, Day?, Topic, Subtopics?, Mins?, Notes?]
    if (cells.length >= 2 && /^\d+$/.test(cells[0])) {
      const minsCandidate = parseInt(String(cells[3] || '').replace(/[^\d]/g, ''), 10);
      const hasMins = cells[3] && /^\d+/.test(cells[3]);
      pushLesson(currentModule, {
        day_number: cells[0],
        topic: cells[1] || '',
        subtopics_text: (cells[2] || '').replace(/;/g, ', '),
        duration_minutes: String(hasMins ? Math.max(10, minsCandidate || 60) : 60),
        notes_content: hasMins ? cells.slice(4).join(', ') : cells.slice(3).join(', '),
      });
    } else if (cells.length >= 3 && /^\d+$/.test(cells[1])) {
      const modName = cleanModuleName(cells[0]) || currentModule;
      currentModule = modName;
      const minsCandidate = parseInt(String(cells[4] || '').replace(/[^\d]/g, ''), 10);
      const hasMins = cells[4] && /^\d+/.test(cells[4]);
      pushLesson(modName, {
        day_number: cells[1],
        topic: cells[2] || '',
        subtopics_text: (cells[3] || '').replace(/;/g, ', '),
        duration_minutes: String(hasMins ? Math.max(10, minsCandidate || 60) : 60),
        notes_content: hasMins ? cells.slice(5).join(', ') : cells.slice(4).join(', '),
      });
    } else if (cells[0]) {
      const hasMins = cells[2] && /^\d+$/.test(cells[2]);
      pushLesson(currentModule, {
        day_number: '',
        topic: cells[0],
        subtopics_text: (cells[1] || '').replace(/;/g, ', '),
        duration_minutes: String(hasMins ? Math.max(10, Number(cells[2]) || 60) : 60),
        notes_content: hasMins ? cells.slice(3).join(', ') : cells.slice(2).join(', '),
      });
    }
  });

  return grouped;
}

/**
 * Parse an uploaded CSV, TXT, XLS, or XLSX file and split rows automatically by module name.
 * Returns an array of `{ moduleName, lessons }` entries.
 */
export async function parseCoursePlanFile(file, existingModuleNames = [], activeModuleName = '') {
  const lowerName = String(file?.name || '').toLowerCase();
  const isExcel = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls');
  const fallbackName = activeModuleName || existingModuleNames[0] || 'General';

  let workbook;
  if (isExcel) {
    const buffer = await file.arrayBuffer();
    workbook = XLSX.read(buffer, { type: 'array' });
  } else {
    const text = await file.text();
    workbook = XLSX.read(text, { type: 'string' });
  }

  const sheetNames = workbook.SheetNames || [];
  const merged = new Map();

  sheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) return;
    const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: false });
    if (!Array.isArray(matrix) || matrix.length === 0) return;

    const sheetFallback =
      sheetNames.length > 1 && !/^sheet\d+$/i.test(sheetName.trim())
        ? sheetName.trim()
        : fallbackName;

    const sheetGrouped = parseMatrixRows(matrix, sheetFallback);
    sheetGrouped.forEach((lessons, modName) => {
      if (!lessons || lessons.length === 0) return;
      const existingKey = Array.from(merged.keys()).find(
        (k) => k.toLowerCase() === modName.toLowerCase()
      );
      const targetKey = existingKey || modName;
      const prev = merged.get(targetKey) || [];
      merged.set(targetKey, [...prev, ...lessons]);
    });
  });

  return Array.from(merged.entries()).map(([moduleName, lessons]) => ({
    moduleName,
    lessons,
  }));
}

export function downloadSampleCoursePlanExcel(moduleNames = []) {
  const mods = moduleNames.length > 0 ? moduleNames : ['Python', 'Deep Learning'];
  const rows = [['Module', 'Day', 'Topic', 'Subtopics', 'Mins', 'Notes']];

  mods.forEach((modName, idx) => {
    rows.push([
      modName,
      1,
      `Introduction to ${modName}`,
      `${modName} setup, Core concepts, Overview`,
      60,
      `Day 1 summary for ${modName}`,
    ]);
    rows.push([
      modName,
      2,
      `${modName} Core Workflows`,
      `Hands-on exercises, Best practices`,
      idx === 0 ? 60 : 90,
      `Day 2 practice & summary for ${modName}`,
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Course_Modules_Plan');
  XLSX.writeFile(wb, 'course_modules_plan_sample.xlsx');
}
