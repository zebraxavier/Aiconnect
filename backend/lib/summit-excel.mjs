import sharp from 'sharp';
import { workshopDateLabel } from './summit-event.mjs';

const encoder = new TextEncoder();
const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relationshipPackage = 'http://schemas.openxmlformats.org/package/2006/relationships';
const drawing = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const drawingMain = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const picturePadding = 8;
const emuPerPixel = 9525;
const msPerDay = 86_400_000;
const istOffsetMs = 19_800_000;
const excelUnixEpoch = 25_569;
const paymentStatus = { unpaid: 'Unpaid', review: 'Awaiting review', needs_update: 'New proof requested', confirmed: 'Confirmed' };

function escape(value) {
  return String(value ?? '').toWellFormed()
    // XML disallows these control characters even in text nodes.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/_(?=x[\da-f]{4}_)/gi, '_x005F_')
    .replace(/[&<>\r]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\r': '&#13;' })[character]);
}

function cells(values, { heading = false, height } = {}) {
  const row = values.map(value => {
    if (value instanceof Date) return `<c t="n" s="2"><v>${excelUnixEpoch + (value.getTime() + istOffsetMs) / msPerDay}</v></c>`;
    if (typeof value === 'number') return `<c t="n"${heading ? ' s="1"' : ''}><v>${value}</v></c>`;
    return `<c t="inlineStr"${heading ? ' s="1"' : ''}><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
  });
  return `<row${height ? ` ht="${height}" customHeight="1"` : ''}>${row.join('')}</row>`;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function header(length, words, dwords) {
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  for (const [offset, value] of words) view.setUint16(offset, value, true);
  for (const [offset, value] of dwords) view.setUint32(offset, value, true);
  return bytes;
}

function archive(files) {
  const local = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  for (const [path, contents] of Object.entries(files)) {
    const name = encoder.encode(path);
    const bytes = typeof contents === 'string' ? encoder.encode(contents) : contents;
    const crc = crc32(bytes);
    const entry = header(30, [[4, 20], [12, 33], [26, name.length]], [[0, 0x04034b50], [14, crc], [18, bytes.length], [22, bytes.length]]);
    const listing = header(46, [[4, 20], [6, 20], [14, 33], [28, name.length]], [[0, 0x02014b50], [16, crc], [20, bytes.length], [24, bytes.length], [42, offset]]);
    local.push(entry, name, bytes);
    directory.push(listing, name);
    offset += entry.length + name.length + bytes.length;
    directorySize += listing.length + name.length;
  }
  const count = Object.keys(files).length;
  const footer = header(22, [[8, count], [10, count]], [[0, 0x06054b50], [12, directorySize], [16, offset]]);
  return new Blob([...local, ...directory, footer], { type: workbookType });
}

// Full keeps text readable for the organizer export. Daily emails use smaller images to stay under mail size limits.
const screenshotSizes = {
  full: { width: 1600, height: 2000, jpeg: { quality: 90, chromaSubsampling: '4:4:4' } },
  compact: { width: 900, height: 1400, jpeg: { quality: 72 } },
  small: { width: 600, height: 1000, jpeg: { quality: 60 } },
};

async function prepareScreenshot(key, readScreenshot, size = 'full') {
  if (!key || !screenshotSizes[size]) return null;
  const { width, height, jpeg } = screenshotSizes[size];
  try {
    const object = await readScreenshot(key);
    if (!object) return null;
    // Keep text readable when enlarged and use one Excel-compatible media format.
    const { data, info } = await sharp(object.body, { limitInputPixels: 40_000_000, autoOrient: true })
      .resize({ width, height, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg(jpeg)
      .toBuffer({ resolveWithObject: true });
    const scale = Math.min(1, 240 / Math.max(info.width, info.height));
    return { data, width: Math.max(1, Math.round(info.width * scale)), height: Math.max(1, Math.round(info.height * scale)) };
  } catch {
    return null;
  }
}

function pictureAnchor(picture, column, id) {
  const mark = (name, x, y) => `<xdr:${name}><xdr:col>${column}</xdr:col><xdr:colOff>${x * emuPerPixel}</xdr:colOff><xdr:row>${picture.row}</xdr:row><xdr:rowOff>${y * emuPerPixel}</xdr:rowOff></xdr:${name}>`;
  return `<xdr:twoCellAnchor editAs="twoCell">
    ${mark('from', picturePadding, picturePadding)}
    ${mark('to', picture.width + picturePadding, picture.height + picturePadding)}
    <xdr:pic>
      <xdr:nvPicPr><xdr:cNvPr id="${id}" name="Payment screenshot ${id}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>
      <xdr:blipFill><a:blip r:embed="rId${id}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
      <xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
    </xdr:pic><xdr:clientData/>
  </xdr:twoCellAnchor>`;
}

function screenshotParts(pictures, column) {
  const parts = {};
  const anchors = [];
  const imageRelationships = [];
  for (const [index, picture] of pictures.entries()) {
    const id = index + 1;
    const name = `screenshot-${id}.jpg`;
    parts[`xl/media/${name}`] = picture.data;
    anchors.push(pictureAnchor(picture, column, id));
    imageRelationships.push(`<Relationship Id="rId${id}" Type="${relationships}/image" Target="../media/${name}"/>`);
  }
  return {
    ...parts,
    'xl/worksheets/_rels/sheet1.xml.rels': `${xml}<Relationships xmlns="${relationshipPackage}"><Relationship Id="rId1" Type="${relationships}/drawing" Target="../drawings/drawing1.xml"/></Relationships>`,
    'xl/drawings/drawing1.xml': `${xml}<xdr:wsDr xmlns:xdr="${drawing}" xmlns:a="${drawingMain}" xmlns:r="${relationships}">${anchors.join('')}</xdr:wsDr>`,
    'xl/drawings/_rels/drawing1.xml.rels': `${xml}<Relationships xmlns="${relationshipPackage}">${imageRelationships.join('')}</Relationships>`,
  };
}

export async function makeWorkbook(records, readScreenshot) {
  const approval = { unpaid: 'Not approved', review: 'Pending', needs_update: 'Not approved', confirmed: 'Approved' };
  const mail = { none: 'Not sent', pending: 'Pending', sending: 'Sending', sent: 'Sent', failed: 'Delivery failed' };
  const screenshotLabel = 'Payment proof (screenshot)';
  const columns = [
    ['Registration reference', 22, row => row.id],
    ['Full name', 30, row => row.name],
    ['Address', 42, row => row.address],
    ['College / University', 34, row => row.college],
    ['Department', 28, row => row.department || 'Department not recorded'],
    ['Degree', 24, row => row.degree],
    ['Mobile', 20, row => row.phone],
    ['Email', 38, row => row.email],
    ['Field of interest', 28, row => row.interest],
    ['Email verified', 16, row => row.email_verified ? 'Yes' : 'No'],
    ['Payment status', 23, row => paymentStatus[row.status] ?? row.status],
    [screenshotLabel, 42, (row, picture) => !picture && (row.proof_key || row.proof_type) ? 'Screenshot unavailable' : ''],
    ['UTR number', 20, row => row.payment_reference],
    ['Proof submitted (IST)', 24, row => row.submitted_at ? new Date(row.submitted_at) : ''],
    ['Approval status', 18, row => approval[row.status] ?? 'Not approved'],
    ['Approval email sent', 22, row => row.status === 'confirmed' ? (mail[row.mail_state] ?? 'Not sent') : 'Not sent'],
    ['Workshop date', 22, row => workshopDateLabel(row.workshop_date)],
  ];
  return paymentWorkbook('Registrations', columns, records, readScreenshot, columns.findIndex(([label]) => label === screenshotLabel));
}

// size is 'compact', 'small' or 'none'; 'none' leaves the screenshots in the organizer dashboard.
export function makeDailyPaymentWorkbook(records, readScreenshot, size = 'compact') {
  const missing = size === 'none' ? 'Too many to attach. Open it in the organizer dashboard.' : 'Screenshot unavailable';
  const columns = [
    ['Person name', 32, row => row.name],
    ['Mobile number', 22, row => row.phone],
    ['Payment screenshot', 42, (row, picture) => picture ? '' : missing],
    ['UTR number', 22, row => row.payment_reference],
  ];
  return paymentWorkbook('Payment proofs', columns, records, readScreenshot, 2, size);
}

export function makeDailyRegistrationWorkbook(records, colleges, departments, workshopDates = []) {
  const columns = [
    ['Registration reference', 22, row => row.id],
    ['Full name', 30, row => row.name],
    ['College / University', 36, row => row.college],
    ['Department', 34, row => row.department],
    ['Degree', 23, row => row.degree],
    ['Mobile', 20, row => row.phone],
    ['Email', 38, row => row.email],
    ['Address', 42, row => row.address],
    ['Field of interest', 28, row => row.interest],
    ['Workshop date', 18, row => workshopDateLabel(row.workshop_date) || 'Date not chosen'],
    ['Email verified', 16, row => row.email_verified ? 'Yes' : 'No'],
    ['Payment status', 23, row => paymentStatus[row.status] ?? row.status],
  ];
  const totals = cells(['Total registrations', records.length], { heading: true, height: 24 });
  const sheets = [
    {
      name: 'Student details',
      headings: columns.map(([label]) => label),
      widths: columns.map(([, width]) => width),
      rows: records.map(row => cells(columns.map(([, , value]) => value(row)))),
    },
    { name: 'College counts', headings: ['College / University', 'Registrations'], widths: [48, 20], rows: colleges.map(row => cells(row)), footer: totals },
    { name: 'Department counts', headings: ['Department', 'Registrations'], widths: [46, 20], rows: departments.map(row => cells(row)), footer: totals },
    { name: 'Workshop date counts', headings: ['Workshop date', 'Registrations', 'Slots held', 'Payment confirmed'], widths: [22, 16, 26, 20], rows: workshopDates.map(row => cells(row)), footer: totals },
  ];
  return packageWorkbook(sheets);
}

async function paymentWorkbook(name, columns, records, readScreenshot, screenshotColumn, size = 'full') {
  const pictures = [];
  const rows = [];
  for (const [index, row] of records.entries()) {
    const picture = await prepareScreenshot(row.proof_key, readScreenshot, size);
    const values = columns.map(([, , value]) => value(row, picture));
    if (picture) pictures.push({ ...picture, row: index + 1 });
    rows.push(cells(values, { height: picture && (picture.height + 2 * picturePadding) * 0.75 }));
  }
  return packageWorkbook([{ name, headings: columns.map(([label]) => label), widths: columns.map(([, width]) => width), rows }], pictures, screenshotColumn);
}

function packageWorkbook(sheets, pictures = [], screenshotColumn) {
  const pictureTypes = pictures.length ? '<Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : '';
  const worksheets = {};
  const types = [];
  const sheetList = [];
  const sheetRelationships = [];
  for (const [index, sheet] of sheets.entries()) {
    const id = index + 1;
    const file = `worksheets/sheet${id}.xml`;
    const lastColumn = String.fromCharCode(64 + sheet.headings.length);
    const filterBounds = `A1:${lastColumn}${sheet.rows.length + 1}`;
    const bounds = sheet.footer ? `A1:${lastColumn}${sheet.rows.length + 3}` : filterBounds;
    const footer = sheet.footer ? `<row/>${sheet.footer}` : '';
    const widths = sheet.widths.map((width, column) => `<col min="${column + 1}" max="${column + 1}" width="${width}" customWidth="1"/>`).join('');
    sheetList.push(`<sheet name="${sheet.name}" sheetId="${id}" r:id="rId${id}"/>`);
    types.push(`<Override PartName="/xl/${file}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
    sheetRelationships.push(`<Relationship Id="rId${id}" Type="${relationships}/worksheet" Target="${file}"/>`);
    worksheets[`xl/${file}`] = `${xml}<worksheet xmlns="${spreadsheet}" xmlns:r="${relationships}">
      <dimension ref="${bounds}"/>
      <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>
      <sheetFormatPr defaultRowHeight="14"/><cols>${widths}</cols>
      <sheetData>${cells(sheet.headings, { heading: true, height: 28 })}${sheet.rows.join('')}${footer}</sheetData><autoFilter ref="${filterBounds}"/>${id === 1 && pictures.length ? '<drawing r:id="rId1"/>' : ''}
    </worksheet>`;
  }
  return archive({
    '[Content_Types].xml': `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${pictureTypes}<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${types.join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `${xml}<Relationships xmlns="${relationshipPackage}"><Relationship Id="rId1" Type="${relationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${xml}<workbook xmlns="${spreadsheet}" xmlns:r="${relationships}"><bookViews><workbookView/></bookViews><sheets>${sheetList.join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${xml}<Relationships xmlns="${relationshipPackage}">${sheetRelationships.join('')}<Relationship Id="rId${sheets.length + 1}" Type="${relationships}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${xml}<styleSheet xmlns="${spreadsheet}">
      <numFmts count="1"><numFmt numFmtId="164" formatCode="dd mmm yyyy hh:mm"/></numFmts>
      <fonts count="2"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FF233B50"/><name val="Calibri"/></font></fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE5EEF5"/><bgColor indexed="64"/></patternFill></fill></fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center"/></xf></cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
    </styleSheet>`,
    ...worksheets,
    ...(pictures.length ? screenshotParts(pictures, screenshotColumn) : {}),
  });
}
