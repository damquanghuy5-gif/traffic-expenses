// Tạo file .xlsx không cần thư viện: vài file XML gói trong zip (không nén). Bố cục theo mẫu "Traffic Expenses description".
import { currencyDecimals, localCurrencies, sortedRides, usdOf } from './rides.js';

// ---------- zip (stored) ----------

const CRC_TABLE = (() => {
	const t = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		t[n] = c >>> 0;
	}
	return t;
})();

function crc32(bytes) {
	let c = 0xffffffff;
	for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function zip(files) {
	const enc = new TextEncoder();
	const chunks = [];
	const central = [];
	let offset = 0;
	for (const f of files) {
		const name = enc.encode(f.name);
		const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
		const crc = crc32(data);
		const local = new DataView(new ArrayBuffer(30));
		local.setUint32(0, 0x04034b50, true);
		local.setUint16(4, 20, true);
		local.setUint16(6, 0x0800, true); // tên file UTF-8
		local.setUint16(8, 0, true); // stored
		local.setUint16(10, 0, true);
		local.setUint16(12, 0x21, true); // 1980-01-01
		local.setUint32(14, crc, true);
		local.setUint32(18, data.length, true);
		local.setUint32(22, data.length, true);
		local.setUint16(26, name.length, true);
		local.setUint16(28, 0, true);
		chunks.push(new Uint8Array(local.buffer), name, data);

		const cd = new DataView(new ArrayBuffer(46));
		cd.setUint32(0, 0x02014b50, true);
		cd.setUint16(4, 20, true);
		cd.setUint16(6, 20, true);
		cd.setUint16(8, 0x0800, true);
		cd.setUint16(10, 0, true);
		cd.setUint16(12, 0, true);
		cd.setUint16(14, 0x21, true);
		cd.setUint32(16, crc, true);
		cd.setUint32(20, data.length, true);
		cd.setUint32(24, data.length, true);
		cd.setUint16(28, name.length, true);
		cd.setUint32(42, offset, true);
		central.push(new Uint8Array(cd.buffer), name);
		offset += 30 + name.length + data.length;
	}
	const cdSize = central.reduce((a, b) => a + b.length, 0);
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, 0x06054b50, true);
	end.setUint16(8, files.length, true);
	end.setUint16(10, files.length, true);
	end.setUint32(12, cdSize, true);
	end.setUint32(16, offset, true);
	const parts = [...chunks, ...central, new Uint8Array(end.buffer)];
	const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
	let p = 0;
	for (const part of parts) {
		out.set(part, p);
		p += part.length;
	}
	return out;
}


// ---------- ô và kiểu ----------

const esc = (s) => String(s)
	.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
	// eslint-disable-next-line no-control-regex
	.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

function colName(i) {
	let s = '';
	for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
	return s;
}

const NUM_FMTS = {
	164: 'mmmm d, yyyy',
	165: 'h:mm',
	166: '0.0',
	167: '#,##0',
	168: '#,##0.00',
	169: '#,##0.000',
};
// font: 0 Calibri, 1 Times New Roman, 2 Times New Roman đậm, 3 Arial 14 đậm (tiêu đề)
const FONTS = [
	'<font><sz val="11"/><name val="Calibri"/></font>',
	'<font><sz val="11"/><name val="Times New Roman"/></font>',
	'<font><b/><sz val="11"/><name val="Times New Roman"/></font>',
	'<font><b/><sz val="14"/><name val="Arial"/></font>',
];
const L = 'horizontal="left" vertical="center"';
const R = 'horizontal="right" vertical="center"';
const C = 'horizontal="center" vertical="center"';
const W = 'horizontal="left" vertical="center" wrapText="1"';

// [numFmtId, fontId, borderId (0 không viền, 1 viền mảnh), alignment]
const XF_LIST = {
	plain: [0, 0, 0, ''],
	title: [0, 3, 0, L],
	label: [0, 1, 0, W],
	value: [0, 1, 0, L],
	head: [0, 2, 1, 'horizontal="center" vertical="center" wrapText="1"'],
	no: [0, 1, 1, C],
	date: [164, 1, 1, L],
	text: [0, 1, 1, W],
	time: [165, 1, 1, R],
	km: [166, 1, 1, R],
	int: [167, 1, 1, R],
	dec: [168, 1, 1, R],
	dec3: [169, 1, 1, R],
	box: [0, 1, 1, ''],
	totLabel: [0, 2, 1, C],
	totKm: [166, 2, 1, R],
	totInt: [167, 2, 1, R],
	totDec: [168, 2, 1, R],
	totDec3: [169, 2, 1, R],
};
const S = Object.fromEntries(Object.keys(XF_LIST).map((k, i) => [k, i]));

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
	+ '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
	+ `<numFmts count="${Object.keys(NUM_FMTS).length}">`
	+ Object.entries(NUM_FMTS).map(([id, f]) => `<numFmt numFmtId="${id}" formatCode="${esc(f)}"/>`).join('') + '</numFmts>'
	+ `<fonts count="${FONTS.length}">${FONTS.join('')}</fonts>`
	+ '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
	+ '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>'
	+ '<border><left style="thin"><color auto="1"/></left><right style="thin"><color auto="1"/></right>'
	+ '<top style="thin"><color auto="1"/></top><bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders>'
	+ '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
	+ `<cellXfs count="${Object.keys(XF_LIST).length}">`
	+ Object.values(XF_LIST).map(([num, font, border, align]) => `<xf numFmtId="${num}" fontId="${font}" fillId="0" borderId="${border}" xfId="0"`
		+ ' applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"'
		+ (align ? `><alignment ${align}/></xf>` : '/>')).join('')
	+ '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
	+ '</styleSheet>';

const dateSerial = (iso) => {
	const [y, m, d] = iso.split('-').map(Number);
	return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;
};
const timeSerial = (t) => {
	const [h, m] = t.split(':').map(Number);
	return (h * 60 + m) / 1440;
};

/** Ô: {v} số / chữ, {f, v} công thức kèm giá trị đã tính; s = kiểu. Ô có kiểu mà không có giá trị vẫn được ghi (để có viền). */
function cellXml(ref, c) {
	if (c == null) return '';
	const s = c.s ?? S.plain;
	if (c.f != null) return `<c r="${ref}" s="${s}"><f>${esc(c.f)}</f><v>${c.v ?? 0}</v></c>`;
	if (typeof c.v === 'number') return `<c r="${ref}" s="${s}"><v>${c.v}</v></c>`;
	if (c.v == null || c.v === '') return s ? `<c r="${ref}" s="${s}"/>` : '';
	return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
}

function sheetXml(rows, { widths, heights, merges, freezeRow }) {
	const view = `<sheetView workbookViewId="0"><pane ySplit="${freezeRow}" topLeftCell="A${freezeRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView>`;
	const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
	const body = rows.map((row, r) => {
		const cells = (row || []).map((c, i) => cellXml(`${colName(i)}${r + 1}`, c)).join('');
		const ht = heights[r] ? ` ht="${heights[r]}" customHeight="1"` : '';
		return `<row r="${r + 1}"${ht}>${cells}</row>`;
	}).join('');
	const mergeXml = merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
	return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
		+ '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
		+ '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'
		+ `<sheetViews>${view}</sheetViews><sheetFormatPr defaultRowHeight="15"/>`
		+ `<cols>${cols}</cols><sheetData>${body}</sheetData>${mergeXml}`
		+ '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>'
		+ '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>'
		+ `<headerFooter><oddFooter>&amp;CPage &amp;P / &amp;N</oddFooter></headerFooter>`
		+ '</worksheet>';
}

function workbookFiles(sheetName, sheet) {
	const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
		+ '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
		+ '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
		+ '<Default Extension="xml" ContentType="application/xml"/>'
		+ '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
		+ '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
		+ '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
		+ '</Types>';
	const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
		+ '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
		+ '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
		+ '</Relationships>';
	const wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
		+ '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
		+ `<sheets><sheet name="${esc(sheetName)}" sheetId="1" r:id="rId1"/></sheets>`
		+ '<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">\'' + esc(sheetName.replace(/'/g, "''")) + '\'!$7:$8</definedName></definedNames>'
		+ '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>';
	const wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
		+ '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
		+ '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
		+ '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
		+ '</Relationships>';
	return [
		{ name: '[Content_Types].xml', data: ct },
		{ name: '_rels/.rels', data: rootRels },
		{ name: 'xl/workbook.xml', data: wb },
		{ name: 'xl/_rels/workbook.xml.rels', data: wbRels },
		{ name: 'xl/styles.xml', data: STYLES },
		{ name: 'xl/worksheets/sheet1.xml', data: sheet },
	];
}

// ---------- bảng Traffic Expenses ----------

const curHead = (c) => (c === 'VND' ? 'VNĐ' : c);
/** Số tròn thì hiện không có số lẻ như mẫu (207), có lẻ thì theo số lẻ của loại tiền (72.50). */
const moneyStyle = (code, total = false, value = 0) => {
	const d = Number.isInteger(Math.round(value * 1000) / 1000) ? 0 : currencyDecimals(code);
	if (total) return d === 0 ? S.totInt : d === 3 ? S.totDec3 : S.totDec;
	return d === 0 ? S.int : d === 3 ? S.dec3 : S.dec;
};
const usdStyle = (v) => moneyStyle('USD', false, v);

/** Chiều cao dòng đủ cho chữ xuống dòng (Excel không tự giãn dòng khi mở file). */
function rowHeight(texts, min = 30) {
	let lines = 1;
	for (const [text, width] of texts) {
		if (!text) continue;
		lines = Math.max(lines, Math.ceil(String(text).length / (width * 1.1)));
	}
	return Math.max(min, lines * 15 + 6);
}

/** Tạo file Excel cho một chuyến công tác. Trả về Uint8Array. */
export function trafficWorkbook(trip) {
	const locals = localCurrencies(trip);
	const moneyCols = [...locals, 'USD'];
	// A No | B Date | C Means | D From | E To | F Start | G Finish | H Distance | tiền... | USD | Purpose
	const FIRST_MONEY = 8;
	const USD_COL = FIRST_MONEY + locals.length;
	const PURPOSE_COL = USD_COL + 1;
	const ncols = PURPOSE_COL + 1;
	const widths = [6, 19, 10, 18, 18, 9, 9, 10, ...moneyCols.map((c) => (currencyDecimals(c) === 0 ? 12 : 10)), 38];
	const box = () => Array.from({ length: ncols }, () => ({ s: S.box }));

	const rows = [];
	const heights = {};
	const merges = [];
	rows.push([{ v: 'Traffic Expenses description', s: S.title }]);
	heights[0] = 24;
	rows.push([]);
	rows.push([null, { v: 'Name / Họ và Tên', s: S.label }, { v: trip.person, s: S.value }]);
	rows.push([null, { v: 'Team / Phòng', s: S.label }, { v: trip.team ?? '', s: S.value }]);
	rows.push([null, { v: "Project's name\nTên Dự án", s: S.label }, { v: trip.project, s: S.value }]);
	heights[4] = 30;
	rows.push([]);

	// tiêu đề 2 tầng (dòng 7, 8)
	const h1 = box().map(() => ({ s: S.head }));
	const h2 = box().map(() => ({ s: S.head }));
	const single = (col, text) => {
		h1[col] = { v: text, s: S.head };
		merges.push(`${colName(col)}7:${colName(col)}8`);
	};
	single(0, 'No.');
	single(1, 'Date');
	single(2, 'Means');
	single(3, 'From');
	single(4, 'To');
	h1[5] = { v: 'Time', s: S.head };
	merges.push('F7:G7');
	h2[5] = { v: 'Start', s: S.head };
	h2[6] = { v: 'Finish', s: S.head };
	single(7, 'Distance');
	h1[FIRST_MONEY] = { v: 'Expense', s: S.head };
	if (moneyCols.length > 1) merges.push(`${colName(FIRST_MONEY)}7:${colName(USD_COL)}7`);
	moneyCols.forEach((c, i) => { h2[FIRST_MONEY + i] = { v: curHead(c), s: S.head }; });
	single(PURPOSE_COL, 'Purpose');
	rows.push(h1, h2);
	heights[6] = 30;
	heights[7] = 30;

	const rides = sortedRides(trip);
	rides.forEach((r, i) => {
		const row = box();
		row[0] = { v: i + 1, s: S.no };
		row[1] = { v: dateSerial(r.date), s: S.date };
		row[2] = { v: r.means, s: S.text };
		row[3] = { v: r.from, s: S.text };
		row[4] = { v: r.to, s: S.text };
		if (r.start) row[5] = { v: timeSerial(r.start), s: S.time };
		if (r.finish) row[6] = { v: timeSerial(r.finish), s: S.time };
		if (r.km != null) row[7] = { v: r.km, s: S.km };
		if (r.currency !== 'USD') {
			const col = FIRST_MONEY + locals.indexOf(r.currency);
			row[col] = { v: r.amount, s: moneyStyle(r.currency, false, r.amount) };
		}
		const usd = usdOf(r);
		if (usd != null) row[USD_COL] = { v: usd, s: usdStyle(usd) };
		row[PURPOSE_COL] = { v: r.purpose, s: S.text };
		heights[rows.length] = rowHeight([[r.purpose, widths[PURPOSE_COL]], [r.from, widths[3]], [r.to, widths[4]]]);
		rows.push(row);
	});

	// dòng tổng
	const first = 9;
	const last = 8 + rides.length;
	const tot = box();
	tot[0] = { v: 'Total', s: S.totLabel };
	merges.push(`A${last + 1}:G${last + 1}`);
	const sum = (col, s, value) => {
		const L1 = colName(col);
		tot[col] = rides.length ? { f: `SUM(${L1}${first}:${L1}${last})`, v: value, s } : { v: 0, s };
	};
	sum(7, S.totKm, rides.reduce((a, r) => a + (r.km || 0), 0));
	locals.forEach((c, i) => {
		const v = rides.reduce((a, r) => a + (r.currency === c ? r.amount : 0), 0);
		sum(FIRST_MONEY + i, moneyStyle(c, true, v), v);
	});
	const usdTotal = rides.reduce((a, r) => a + (usdOf(r) || 0), 0);
	sum(USD_COL, moneyStyle('USD', true, usdTotal), usdTotal);
	heights[rows.length] = 26;
	rows.push(tot);

	const sheet = sheetXml(rows, { widths, heights, merges, freezeRow: 8 });
	return zip(workbookFiles('Traffic Expenses', sheet));
}

/** Tên file: Traffic expenses_<dự án>_<tên>.xlsx */
export function workbookName(trip) {
	const clean = (s) => String(s ?? '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
	return `${['Traffic expenses', clean(trip.project), clean(trip.person)].filter(Boolean).join('_')}.xlsx`;
}
