// Logic thuần (không đụng tới giao diện): đọc số, sắp xếp chuyến đi, mục đích tự sinh, chiều về, nhân bản, gợi ý tuyến.

/** Số chữ số lẻ của một loại tiền (VND 0, SAR 2, KWD 3...). */
const decimalsCache = new Map();
export function currencyDecimals(code) {
	if (decimalsCache.has(code)) return decimalsCache.get(code);
	let d = 2;
	try {
		d = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits;
	} catch {
		d = 2;
	}
	decimalsCache.set(code, d);
	return d;
}

export function roundTo(x, decimals) {
	const f = 10 ** decimals;
	return Math.round((x + Number.EPSILON) * f) / f;
}

/**
 * Đọc số gõ theo kiểu Việt hoặc Anh: "297.000" / "297,000" (tiền không có số lẻ) = 297000, "30,8" / "30.8" = 30.8.
 * decimals = 0 nghĩa là dấu chấm/phẩy theo sau đúng 3 chữ số là dấu ngăn hàng nghìn. Trả về NaN nếu không đọc được.
 */
export function parseAmount(text, decimals = 2) {
	if (text == null) return NaN;
	let s = String(text).trim().replace(/[\s _']/g, '');
	if (s === '' || !/^[0-9.,]+$/.test(s)) return NaN;
	const dots = (s.match(/\./g) || []).length;
	const commas = (s.match(/,/g) || []).length;
	if (dots > 0 && commas > 0) {
		const decSep = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
		const groupSep = decSep === '.' ? ',' : '.';
		s = s.split(groupSep).join('').replace(decSep, '.');
	} else if (dots + commas > 1) {
		s = s.replace(/[.,]/g, '');
	} else if (dots + commas === 1) {
		const sep = dots ? '.' : ',';
		const after = s.length - s.indexOf(sep) - 1;
		s = after === 3 && decimals === 0 ? s.replace(sep, '') : s.replace(sep, '.');
	}
	const n = Number(s);
	return Number.isFinite(n) ? n : NaN;
}

// Tên chỗ chung chung viết thường trong câu mục đích ("Go from hotel to site"); tên riêng giữ nguyên.
const GENERIC_PLACES = new Set([
	'home', 'hotel', 'site', 'airport', 'office', 'station', 'restaurant', 'port', 'camp', 'factory', 'plant',
	'warehouse', 'hospital', 'market', 'mall', 'embassy', 'client', 'customer', 'supplier', 'workshop',
]);
const placeWord = (p) => {
	const s = String(p ?? '').trim();
	return GENERIC_PLACES.has(s.toLowerCase()) ? s.toLowerCase() : s;
};

/** Mục đích mặc định: "Go from hotel to site". */
export function autoPurpose(from, to) {
	const a = placeWord(from);
	const b = placeWord(to);
	if (!a && !b) return '';
	return `Go from ${a || '…'} to ${b || '…'}`;
}

/** Thêm n ngày vào ngày dạng YYYY-MM-DD. */
export function addDays(iso, n) {
	const [y, m, d] = iso.split('-').map(Number);
	const t = new Date(Date.UTC(y, m - 1, d + n));
	return t.toISOString().slice(0, 10);
}

const timeKey = (t) => (t ? t.padStart(5, '0') : '99:99');

/** Chuyến đi xếp theo ngày, rồi giờ đi, rồi thứ tự nhập. */
export function sortedRides(trip) {
	return trip.rides
		.map((r, i) => [r, i])
		.sort(([a, i], [b, j]) => a.date.localeCompare(b.date) || timeKey(a.start).localeCompare(timeKey(b.start))
			|| (a.createdAt ?? i) - (b.createdAt ?? j))
		.map(([r]) => r);
}

/** Các cột tiền nội địa trong bảng xuất: tiền khai báo của chuyến + tiền gặp trong các dòng (trừ USD). */
export function localCurrencies(trip) {
	const list = [...(trip.currencies || [])];
	for (const r of trip.rides) if (r.currency && !list.includes(r.currency)) list.push(r.currency);
	return list.filter((c) => c !== 'USD');
}

/** Số USD của một dòng: đi bằng USD thì chính là số tiền, còn lại là số tự nhập (có thể trống). */
export function usdOf(ride) {
	if (ride.currency === 'USD') return ride.amount ?? null;
	return ride.usd ?? null;
}

/** Tổng km, tổng từng loại tiền và tổng USD. */
export function totals(trip) {
	const out = { km: 0, usd: 0, byCurrency: {} };
	for (const r of trip.rides) {
		out.km += r.km || 0;
		out.usd += usdOf(r) || 0;
		if (r.currency !== 'USD' && r.amount) out.byCurrency[r.currency] = (out.byCurrency[r.currency] || 0) + r.amount;
	}
	out.km = roundTo(out.km, 1);
	out.usd = roundTo(out.usd, 2);
	for (const c of Object.keys(out.byCurrency)) out.byCurrency[c] = roundTo(out.byCurrency[c], currencyDecimals(c));
	return out;
}

/** Trả về lỗi (tiếng Việt) hoặc null nếu dòng hợp lệ. */
export function validateRide(r) {
	if (!r.date) return 'Chọn ngày.';
	if (!r.means?.trim()) return 'Nhập phương tiện (Taxi, Bus...).';
	if (!r.from?.trim() || !r.to?.trim()) return 'Nhập điểm đi và điểm đến.';
	if (r.km != null && !(r.km >= 0)) return 'Quãng đường không hợp lệ.';
	if (!(r.amount > 0)) return 'Số tiền phải lớn hơn 0.';
	if (r.currency !== 'USD' && r.usd != null && !(r.usd >= 0)) return 'Số USD không hợp lệ.';
	if (r.start && r.finish && r.start === r.finish) return 'Giờ đến trùng giờ đi.';
	return null;
}

/** Nháp cho chiều về: đảo điểm đi/đến, cùng ngày và phương tiện; giờ, km, tiền để trống. */
export function returnDraft(r) {
	return {
		date: r.date, means: r.means, from: r.to, to: r.from, start: '', finish: '', km: null,
		currency: r.currency, amount: null, usd: null, purpose: autoPurpose(r.to, r.from), purposeAuto: true,
	};
}

/** Nháp nhân bản sang ngày hôm sau (giữ mọi số để sửa lại cho nhanh). */
export function duplicateDraft(r) {
	const { id: _id, createdAt: _c, ...rest } = r;
	return { ...rest, date: addDays(r.date, 1) };
}

/** Các giá trị đã dùng (mới nhất trước) cho ô gợi ý: phương tiện, địa điểm. */
export function usedValues(trips) {
	const means = new Map();
	const places = new Map();
	const all = trips.flatMap((t) => t.rides).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
	for (const r of all) {
		for (const [map, v] of [[means, r.means], [places, r.from], [places, r.to]]) {
			const s = v?.trim();
			if (s && !map.has(s.toLowerCase())) map.set(s.toLowerCase(), s);
		}
	}
	return { means: [...means.values()], places: [...places.values()] };
}

/** Lần đi gần nhất cùng tuyến (không phân biệt hoa thường), để gợi ý km / tiền. */
export function lastSameRoute(trips, from, to, exceptId) {
	const f = from?.trim().toLowerCase();
	const t = to?.trim().toLowerCase();
	if (!f || !t) return null;
	let best = null;
	for (const r of trips.flatMap((x) => x.rides)) {
		if (r.id === exceptId || r.from?.trim().toLowerCase() !== f || r.to?.trim().toLowerCase() !== t) continue;
		if (!best || (r.createdAt ?? 0) > (best.createdAt ?? 0)) best = r;
	}
	return best;
}

/** Thời gian chuyến đi (phút), qua nửa đêm thì cộng 1 ngày. null nếu thiếu giờ. */
export function durationMinutes(start, finish) {
	if (!start || !finish) return null;
	const m = (t) => { const [h, mm] = t.split(':').map(Number); return h * 60 + mm; };
	let d = m(finish) - m(start);
	if (d < 0) d += 1440;
	return d;
}
