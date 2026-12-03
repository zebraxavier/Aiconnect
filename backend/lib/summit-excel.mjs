const encoder = new TextEncoder();
const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relationshipPackage = 'http://schemas.openxmlformats.org/package/2006/relationships';
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function escape(value) {
  // XML disallows these control characters even in text nodes.
  // eslint-disable-next-line no-control-regex
  return String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character]);
}

function cells(values) {
  return `<row>${values.map(value => `<c t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`).join('')}</row>`;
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
  for (const [path, text] of Object.entries(files)) {
    const name = encoder.encode(path);
    const bytes = encoder.encode(text);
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

export function makeWorkbook(records) {
  const status = { unpaid: 'Unpaid', review: 'Awaiting review', needs_update: 'New proof requested', confirmed: 'Confirmed' };
  const date = time => time ? new Date(time).toISOString() : '';
  const columns = ['Registration reference','Full name','Address','College / University','Degree','Mobile','Email','Field of interest','Email verified','Payment status','Payment fee','UPI transaction reference','Proof submitted (UTC)','Approved (UTC)','Confirmation email','Email sent (UTC)','Registered (UTC)'];
  const rows = records.map(row => cells([row.id, row.name, row.address, row.college, row.degree, row.phone, row.email, row.interest, row.email_verified ? 'Yes' : 'No', status[row.status], row.payment_fee, row.payment_reference, date(row.submitted_at), date(row.approved_at), row.status === 'confirmed' && row.mail_state !== 'none' ? row.mail_state : '', row.status === 'confirmed' ? date(row.mail_sent_at) : '', date(row.created_at)]));
  return archive({
    '[Content_Types].xml': `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `${xml}<Relationships xmlns="${relationshipPackage}"><Relationship Id="rId1" Type="${relationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${xml}<workbook xmlns="${spreadsheet}" xmlns:r="${relationships}"><sheets><sheet name="Registrations" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${xml}<Relationships xmlns="${relationshipPackage}"><Relationship Id="rId1" Type="${relationships}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `${xml}<worksheet xmlns="${spreadsheet}"><sheetData>${cells(columns)}${rows.join('')}</sheetData><autoFilter ref="A1:Q${records.length + 1}"/></worksheet>`,
  });
}
