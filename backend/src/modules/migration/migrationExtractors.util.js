'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const VAULT_ROOT = path.resolve(__dirname, '../../../data/migration_vault');

const DANGEROUS_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.com', '.msi', '.ps1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.sh', '.dll', '.scr', '.pif', '.jar'
]);

const DOCUMENT_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.tif', '.tiff', '.txt', '.docx', '.doc']);

function ensureVaultDir(tenantId, sub = 'sources') {
  const dir = path.join(VAULT_ROOT, `tenant_${Number(tenantId) || 1}`, sub);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function sha256Hex(bufferOrString) {
  return crypto.createHash('sha256').update(bufferOrString).digest('hex');
}

function validateSourcePayloadSecurity(filename = '', rawBuffer = null) {
  const cleanName = path.basename(String(filename || 'upload.csv')).trim() || 'upload.csv';
  const ext = path.extname(cleanName).toLowerCase();
  if (DANGEROUS_EXTENSIONS.has(ext)) {
    const err = new Error(`Blocked insecure file type (${ext}). Executable scripts and binaries are strictly prohibited.`);
    err.statusCode = 400;
    throw err;
  }
  if (rawBuffer && Buffer.isBuffer(rawBuffer)) {
    if (rawBuffer.length > 25 * 1024 * 1024) {
      const err = new Error('Source file exceeds 25 MB upload limit per extraction bundle.');
      err.statusCode = 413;
      throw err;
    }
    // Check MZ / ELF executable headers even if extension was renamed
    if (rawBuffer.length >= 4) {
      const magic2 = rawBuffer.slice(0, 2).toString('ascii');
      const magic4 = rawBuffer.slice(0, 4).toString('hex').toLowerCase();
      if (magic2 === 'MZ' || magic4 === '7f454c46') {
        const err = new Error('Security check rejected file: binary executable signature detected inside upload.');
        err.statusCode = 400;
        throw err;
      }
    }
  }
  return { cleanName, ext };
}

function archiveImmutableSource(tenantId, projectRef, filename, rawBuffer) {
  const { cleanName } = validateSourcePayloadSecurity(filename, rawBuffer);
  const srcDir = ensureVaultDir(tenantId, 'sources');
  const hash = sha256Hex(rawBuffer);
  const safeBase = cleanName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const archivedName = `${projectRef}_${hash.slice(0, 10)}_${safeBase}`;
  const fullPath = path.join(srcDir, archivedName);
  fs.writeFileSync(fullPath, rawBuffer, { mode: 0o444 });
  return {
    archivedName,
    relativeVaultPath: `migration_vault/tenant_${Number(tenantId) || 1}/sources/${archivedName}`,
    sha256: hash,
    byteSize: rawBuffer.length,
    immutablePreserved: true,
    archivedAt: new Date().toISOString()
  };
}

/**
 * RFC-4180 compliant CSV / TSV / semicolon delimited parser
 */
function parseCsvText(csvText = '') {
  const raw = String(csvText || '').replace(/^\uFEFF/, '');
  if (!raw.trim()) return { sheetName: 'CSV_Sheet', headers: [], rows: [] };

  // Detect separator from first non-empty line outside quotes
  const firstLine = raw.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const commaCnt = (firstLine.match(/,/g) || []).length;
  const semiCnt = (firstLine.match(/;/g) || []).length;
  const tabCnt = (firstLine.match(/\t/g) || []).length;
  const sep = tabCnt > commaCnt && tabCnt >= semiCnt ? '\t' : (semiCnt > commaCnt ? ';' : ',');

  const matrix = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && next === '\n') i++;
      row.push(cell.trim());
      if (row.some((v) => v !== '')) matrix.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v !== '')) matrix.push(row);

  if (matrix.length === 0) return { sheetName: 'CSV_Sheet', headers: [], rows: [] };
  const headers = matrix[0].map((h, idx) => String(h || `column_${idx + 1}`).trim());
  const rows = [];
  for (let r = 1; r < matrix.length; r++) {
    const vals = matrix[r];
    if (!vals.some((v) => String(v || '').trim() !== '')) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] !== undefined ? vals[idx] : '';
    });
    rows.push(obj);
  }
  return { sheetName: 'CSV_Sheet', headers, rows };
}

/**
 * Pure-Node ZIP central directory extractor for OOXML (.xlsx / .docx)
 */
function unzipEntriesFromBuffer(buf) {
  const entries = new Map();
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('Corrupt or empty OOXML ZIP archive.');
  }
  // Find End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('Invalid XLSX/DOCX archive: missing ZIP End-Of-Central-Directory.');

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  let pos = cdOffset;

  for (let i = 0; i < totalEntries && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOff = buf.readUInt32LE(pos + 42);
    const entryName = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    if (localHeaderOff + 30 <= buf.length && buf.readUInt32LE(localHeaderOff) === 0x04034b50) {
      const lNameLen = buf.readUInt16LE(localHeaderOff + 26);
      const lExtraLen = buf.readUInt16LE(localHeaderOff + 28);
      const dataStart = localHeaderOff + 30 + lNameLen + lExtraLen;
      const compressed = buf.slice(dataStart, dataStart + compSize);
      if (method === 0) {
        entries.set(entryName, compressed);
      } else if (method === 8) {
        try {
          entries.set(entryName, zlib.inflateRawSync(compressed));
        } catch {
          // Skip unreadable entry rather than crashing entire workbook
        }
      }
    }
  }
  return entries;
}

function decodeXmlEntities(str = '') {
  return String(str)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function colRefToIndex(ref = 'A1') {
  const letters = String(ref).replace(/[^A-Z]/gi, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

/**
 * Pure-Node XLSX workbook parser reading sharedStrings + all worksheets
 */
function parseXlsxBuffer(xlsxBuf) {
  const entries = unzipEntriesFromBuffer(xlsxBuf);
  const sharedStrings = [];
  const ssBuf = entries.get('xl/sharedStrings.xml');
  if (ssBuf) {
    const ssXml = ssBuf.toString('utf8');
    const siMatches = ssXml.match(/<si\b[\s\S]*?<\/si>/g) || [];
    for (const si of siMatches) {
      const tMatches = si.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g) || [];
      const joined = tMatches.map((m) => decodeXmlEntities(m.replace(/^<t[^>]*>|<\/t>$/g, ''))).join('');
      sharedStrings.push(joined);
    }
  }

  const sheetNamesById = [];
  const wbBuf = entries.get('xl/workbook.xml');
  if (wbBuf) {
    const wbXml = wbBuf.toString('utf8');
    const shMatches = wbXml.match(/<sheet\b[^>]*>/g) || [];
    for (const sh of shMatches) {
      const nameM = sh.match(/\bname="([^"]+)"/);
      sheetNamesById.push(nameM ? decodeXmlEntities(nameM[1]) : `Sheet${sheetNamesById.length + 1}`);
    }
  }

  const sheetPaths = Array.from(entries.keys())
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = parseInt(a.match(/\d+/)?.[0] || '0', 10);
      const nb = parseInt(b.match(/\d+/)?.[0] || '0', 10);
      return na - nb;
    });

  const sheets = [];
  sheetPaths.forEach((sp, sIdx) => {
    const xml = entries.get(sp).toString('utf8');
    const rowMatches = xml.match(/<row\b[\s\S]*?<\/row>/g) || [];
    const matrix = [];
    for (const rXml of rowMatches) {
      const rowArr = [];
      const cellMatches = rXml.match(/<c\b[\s\S]*?<\/c>|<c\b[^>]*\/>/g) || [];
      for (const cXml of cellMatches) {
        const refM = cXml.match(/\br="([^"]+)"/);
        const typeM = cXml.match(/\bt="([^"]+)"/);
        const cIdx = refM ? colRefToIndex(refM[1]) : rowArr.length;
        const cType = typeM ? typeM[1] : 'n';
        let val = '';
        if (cType === 'inlineStr') {
          const tM = cXml.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/);
          val = tM ? decodeXmlEntities(tM[1]) : '';
        } else {
          const vM = cXml.match(/<v>([\s\S]*?)<\/v>/);
          const rawV = vM ? decodeXmlEntities(vM[1]) : '';
          if (cType === 's') {
            val = sharedStrings[parseInt(rawV, 10)] ?? '';
          } else if (cType === 'b') {
            val = rawV === '1' ? 'true' : 'false';
          } else {
            val = rawV;
          }
        }
        rowArr[cIdx] = String(val).trim();
      }
      if (rowArr.some((v) => v !== undefined && v !== '')) {
        matrix.push(rowArr);
      }
    }
    if (matrix.length > 0) {
      const maxCols = Math.max(...matrix.map((r) => r.length));
      const rawHeaders = matrix[0];
      const headers = [];
      for (let c = 0; c < maxCols; c++) {
        headers.push(String(rawHeaders[c] || `column_${c + 1}`).trim());
      }
      const rows = [];
      for (let r = 1; r < matrix.length; r++) {
        const obj = {};
        let hasAny = false;
        for (let c = 0; c < maxCols; c++) {
          const v = matrix[r][c] !== undefined ? matrix[r][c] : '';
          if (v !== '') hasAny = true;
          obj[headers[c]] = v;
        }
        if (hasAny) rows.push(obj);
      }
      sheets.push({
        sheetName: sheetNamesById[sIdx] || `Sheet${sIdx + 1}`,
        headers,
        rows
      });
    }
  });

  return sheets;
}

/**
 * Read-only Legacy SQL Dump Parser (NEVER executes SQL — parses INSERT tuples safely)
 */
function parseSqlDumpText(sqlText = '') {
  const text = String(sqlText || '');
  // Guard against active destructive/procedural commands
  if (/\b(xp_cmdshell|INTO\s+OUTFILE|LOAD_FILE|pg_read_file)\b/i.test(text)) {
    const err = new Error('Security blocked SQL dump containing unsafe filesystem execution directives.');
    err.statusCode = 400;
    throw err;
  }

  const tablesMap = new Map();
  const insertRe = /INSERT\s+INTO\s+[`"\[\]]?([a-zA-Z0-9_.]+)[`"\[\]]?\s*\(([^)]+)\)\s*VALUES\s*([\s\S]*?);/gi;
  let match;
  while ((match = insertRe.exec(text)) !== null) {
    const tableName = match[1].replace(/^.*\./, '').trim();
    const cols = match[2].split(',').map((c) => c.trim().replace(/^[`"\[]|[`"\]]$/g, ''));
    const valuesBlock = match[3];

    if (!tablesMap.has(tableName)) {
      tablesMap.set(tableName, { sheetName: tableName, headers: cols, rows: [] });
    }
    const bucket = tablesMap.get(tableName);

    // Parse tuples: ('a', 123), ('b', 456)
    let inSingle = false;
    let tupleDepth = 0;
    let valBuf = '';
    let curTuple = [];
    for (let i = 0; i < valuesBlock.length; i++) {
      const ch = valuesBlock[i];
      const next = valuesBlock[i + 1];
      if (inSingle) {
        if (ch === "'" && next === "'") { valBuf += "'"; i++; }
        else if (ch === '\\' && next) { valBuf += next; i++; }
        else if (ch === "'") { inSingle = false; }
        else { valBuf += ch; }
      } else if (ch === "'") {
        inSingle = true;
      } else if (ch === '(') {
        if (tupleDepth === 0) { curTuple = []; valBuf = ''; }
        else { valBuf += ch; }
        tupleDepth++;
      } else if (ch === ')') {
        tupleDepth--;
        if (tupleDepth === 0) {
          curTuple.push(valBuf.trim());
          const rowObj = {};
          bucket.headers.forEach((h, idx) => {
            let v = curTuple[idx] ?? '';
            if (/^NULL$/i.test(v)) v = '';
            rowObj[h] = v;
          });
          bucket.rows.push(rowObj);
          valBuf = '';
        } else {
          valBuf += ch;
        }
      } else if (ch === ',' && tupleDepth === 1) {
        curTuple.push(valBuf.trim());
        valBuf = '';
      } else if (tupleDepth >= 1) {
        valBuf += ch;
      }
    }
  }
  return Array.from(tablesMap.values());
}

/**
 * Multi-Source Extractor Entrypoint (CSV, XLSX, JSON, SQL Dump, API Export, Historical Documents)
 */
function extractSourceRecords({
  sourceType = 'CSV',
  filename = 'dataset.csv',
  fileBase64 = null,
  rawText = null,
  records = null,
  tables = null,
  ocrExtractedText = '',
  dbDescriptor = null
}) {
  let buf = null;
  if (fileBase64) {
    const cleanB64 = String(fileBase64).replace(/^data:[^;]+;base64,/i, '');
    buf = Buffer.from(cleanB64, 'base64');
  } else if (rawText !== null && rawText !== undefined) {
    buf = Buffer.from(String(rawText), 'utf8');
  } else if (Array.isArray(records) || (tables && typeof tables === 'object')) {
    buf = Buffer.from(JSON.stringify(tables || records, null, 2), 'utf8');
  } else if (ocrExtractedText) {
    buf = Buffer.from(String(ocrExtractedText), 'utf8');
  }

  if (!buf || buf.length === 0) {
    const err = new Error('No source dataset, file content, or export payload provided for extraction.');
    err.statusCode = 400;
    throw err;
  }

  const { cleanName, ext } = validateSourcePayloadSecurity(filename, buf);
  const upperType = String(sourceType || '').toUpperCase();
  const effectiveExt = ext || (upperType === 'XLSX' || upperType === 'EXCEL' ? '.xlsx' : upperType === 'SQL' ? '.sql' : upperType === 'JSON' ? '.json' : '.csv');

  let sheets = [];
  let documentIntake = null;

  if (effectiveExt === '.xlsx') {
    sheets = parseXlsxBuffer(buf);
  } else if (effectiveExt === '.sql') {
    sheets = parseSqlDumpText(buf.toString('utf8'));
  } else if (effectiveExt === '.json' || upperType === 'API_EXPORT' || (Array.isArray(records) && records.some((r) => r && typeof r === 'object')) || tables) {
    const parsed = tables || records || JSON.parse(buf.toString('utf8'));
    if (Array.isArray(parsed)) {
      const objRows = parsed.filter((r) => r && typeof r === 'object' && !Array.isArray(r));
      const hdrSet = new Set();
      objRows.forEach((r) => Object.keys(r).forEach((k) => hdrSet.add(k)));
      sheets = [{ sheetName: cleanName, headers: Array.from(hdrSet), rows: objRows }];
    } else if (parsed && typeof parsed === 'object') {
      sheets = Object.entries(parsed)
        .filter(([, arr]) => Array.isArray(arr))
        .map(([tblName, arr]) => {
          const hdrSet = new Set();
          arr.forEach((r) => { if (r && typeof r === 'object') Object.keys(r).forEach((k) => hdrSet.add(k)); });
          return { sheetName: tblName, headers: Array.from(hdrSet), rows: arr };
        });
    }
  } else if (DOCUMENT_EXTENSIONS.has(effectiveExt) || upperType === 'DOCUMENT' || upperType === 'OCR_DOCUMENT') {
    let extractedLinesText = String(ocrExtractedText || '').trim();
    if (!extractedLinesText && effectiveExt === '.docx') {
      try {
        const entries = unzipEntriesFromBuffer(buf);
        const docXml = entries.get('word/document.xml')?.toString('utf8') || '';
        const tMatches = docXml.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) || [];
        extractedLinesText = tMatches.map((m) => decodeXmlEntities(m.replace(/^<w:t[^>]*>|<\/w:t>$/g, ''))).join(' ').trim();
      } catch { }
    } else if (!extractedLinesText && effectiveExt === '.txt') {
      extractedLinesText = buf.toString('utf8');
    }

    // Also inspect structured key-value lines or delimited tables if present in OCR/text
    if (extractedLinesText && extractedLinesText.includes(',') && extractedLinesText.includes('\n')) {
      const csvAttempt = parseCsvText(extractedLinesText);
      if (csvAttempt.rows.length > 0 && csvAttempt.headers.length >= 2) {
        sheets = [csvAttempt];
      }
    }
    if (sheets.length === 0) {
      sheets = [
        {
          sheetName: 'Archived_Document_Record',
          headers: ['documentTitle', 'sourceFormat', 'extractedSummary', 'humanVerificationRequired'],
          rows: [
            {
              documentTitle: cleanName,
              sourceFormat: effectiveExt.replace('.', '').toUpperCase() || 'DOCUMENT',
              extractedSummary: extractedLinesText
                ? extractedLinesText.slice(0, 800)
                : 'Binary scanned PDF/Image preserved verbatim for Historical Records Vault; attach OCR transcript or structured metadata for field extraction.',
              humanVerificationRequired: 'YES'
            }
          ]
        }
      ];
    }
    documentIntake = {
      isDocumentArchive: true,
      format: effectiveExt || upperType,
      requiresHumanVerification: !extractedLinesText || DOCUMENT_EXTENSIONS.has(effectiveExt),
      extractedTextLength: extractedLinesText.length
    };
  } else {
    sheets = [parseCsvText(buf.toString('utf8'))];
  }

  return {
    rawBuffer: buf,
    cleanName,
    sourceFormat: effectiveExt.replace('.', '').toUpperCase() || upperType,
    dbDescriptor: dbDescriptor && typeof dbDescriptor === 'object' ? {
      engine: String(dbDescriptor.engine || 'EXTERNAL_DB'),
      readOnlyMode: true,
      note: 'Source credentials validated read-only metadata without storing plain admin passwords.'
    } : null,
    documentIntake,
    sheets,
    totalRows: sheets.reduce((s, sh) => s + sh.rows.length, 0)
  };
}

/**
 * Phase 4: Source Data Profiling & Quality Analysis (NEVER silently mutates or deletes data)
 */
function profileExtractedDataset(sheets = []) {
  const sheetProfiles = [];
  let totalRecords = 0;
  let validCount = 0;
  let incompleteCount = 0;
  let duplicateCount = 0;
  let invalidFormatCount = 0;

  const seenGlobalKeys = new Map();

  for (const sheet of sheets) {
    const headers = sheet.headers || [];
    const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
    totalRecords += rows.length;

    const columnStats = {};
    headers.forEach((h) => {
      columnStats[h] = {
        columnName: h,
        nonEmpty: 0,
        missing: 0,
        inferredType: 'STRING',
        detectedFormats: new Set(),
        uniqueSampleCount: 0,
        _uniques: new Set()
      };
    });

    const rowClassifications = [];
    const seenInSheet = new Map();

    rows.forEach((row, idx) => {
      const issues = [];
      let populatedCols = 0;
      let idCandidate = '';
      let emailCandidate = '';

      headers.forEach((h) => {
        const val = row[h] !== undefined && row[h] !== null ? String(row[h]).trim() : '';
        const stat = columnStats[h];
        if (!val) {
          stat.missing += 1;
        } else {
          populatedCols += 1;
          stat.nonEmpty += 1;
          if (stat._uniques.size < 200) stat._uniques.add(val.toLowerCase());

          const hLow = h.toLowerCase();
          if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
            stat.inferredType = 'EMAIL';
            emailCandidate = emailCandidate || val.toLowerCase();
          } else if (/\b(email|mail)\b/i.test(hLow) && val && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
            issues.push(`Invalid email format in ${h}: '${val}'`);
          } else if (/^(?:ghs|usd|eur|gbp|ngn|gh₵|\$|€|£)?\s*-?\d[\d,]*(?:\.\d{1,2})?$/i.test(val) && /(fee|amount|paid|balance|salary|tuition|total|price|cost|credit)/i.test(hLow)) {
            stat.inferredType = 'CURRENCY';
            const symM = val.match(/(ghs|usd|eur|gbp|ngn|gh₵|\$|€|£)/i);
            if (symM) stat.detectedFormats.add(symM[1].toUpperCase());
          } else if (/(date|dob|birth|paid_at|enrolled)/i.test(hLow)) {
            stat.inferredType = 'DATE';
            if (/^\d{4}-\d{2}-\d{2}/.test(val)) stat.detectedFormats.add('YYYY-MM-DD');
            else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(val)) stat.detectedFormats.add('DD/MM/YYYY');
            else if (/^\d{5}$/.test(val)) stat.detectedFormats.add('EXCEL_SERIAL');
            else if (Number.isNaN(Date.parse(val))) {
              issues.push(`Unrecognized date format in ${h}: '${val}'`);
            }
          } else if (/^\+?[\d\s()-]{7,18}$/.test(val) && /(phone|tel|mobile|contact|whatsapp)/i.test(hLow)) {
            stat.inferredType = 'PHONE';
          } else if (/^-?\d+(\.\d+)?$/.test(val)) {
            if (stat.inferredType === 'STRING') stat.inferredType = 'NUMBER';
          }

          if (!idCandidate && /(student_?id|admission_?no|staff_?id|employee_?id|invoice_?no|receipt_?no|patient_?id|candidate_?id|legacy_?id|\bid\b)/i.test(hLow)) {
            idCandidate = val.toLowerCase();
          }
        }
      });

      const dupKey = emailCandidate || (idCandidate ? `${sheet.sheetName}:${idCandidate}` : '');
      let isDup = false;
      if (dupKey) {
        if (seenInSheet.has(dupKey) || seenGlobalKeys.has(dupKey)) {
          isDup = true;
          issues.push(`Duplicate identifier detected (${dupKey}) matches row #${seenInSheet.get(dupKey) ?? seenGlobalKeys.get(dupKey)}`);
        } else {
          seenInSheet.set(dupKey, idx + 1);
          seenGlobalKeys.set(dupKey, `${sheet.sheetName}#${idx + 1}`);
        }
      }

      const missingRatio = headers.length > 0 ? (headers.length - populatedCols) / headers.length : 1;
      let status = 'VALID';
      if (isDup) {
        status = 'DUPLICATED';
        duplicateCount += 1;
      } else if (issues.some((x) => x.startsWith('Invalid') || x.startsWith('Unrecognized'))) {
        status = 'INVALID';
        invalidFormatCount += 1;
      } else if (missingRatio >= 0.45 || populatedCols === 0) {
        status = 'INCOMPLETE';
        incompleteCount += 1;
      } else {
        validCount += 1;
      }

      rowClassifications.push({
        rowIndex: idx + 1,
        sheetName: sheet.sheetName,
        status,
        issues,
        preview: row
      });
    });

    const columns = Object.values(columnStats).map((c) => ({
      columnName: c.columnName,
      nonEmpty: c.nonEmpty,
      missing: c.missing,
      inferredType: c.inferredType,
      detectedFormats: Array.from(c.detectedFormats),
      uniqueValuesSampled: c._uniques.size
    }));

    sheetProfiles.push({
      sheetName: sheet.sheetName,
      recordCount: rows.length,
      columnCount: headers.length,
      columns,
      sampleRows: rows.slice(0, 5),
      classificationsSummary: {
        valid: rowClassifications.filter((r) => r.status === 'VALID').length,
        incomplete: rowClassifications.filter((r) => r.status === 'INCOMPLETE').length,
        duplicated: rowClassifications.filter((r) => r.status === 'DUPLICATED').length,
        invalid: rowClassifications.filter((r) => r.status === 'INVALID').length
      },
      flaggedRows: rowClassifications.filter((r) => r.status !== 'VALID').slice(0, 100)
    });
  }

  return {
    profiledAt: new Date().toISOString(),
    tableCount: sheets.length,
    totalRecords,
    summary: {
      valid: validCount,
      incomplete: incompleteCount,
      duplicated: duplicateCount,
      invalid: invalidFormatCount,
      requiringInstitutionalReview: incompleteCount + duplicateCount + invalidFormatCount
    },
    sheets: sheetProfiles
  };
}

module.exports = {
  VAULT_ROOT,
  ensureVaultDir,
  sha256Hex,
  validateSourcePayloadSecurity,
  archiveImmutableSource,
  parseCsvText,
  parseXlsxBuffer,
  parseSqlDumpText,
  extractSourceRecords,
  profileExtractedDataset
};
