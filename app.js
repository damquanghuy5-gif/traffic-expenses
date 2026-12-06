import {
	addDays, autoPurpose, bulkRides, currencyDecimals, duplicateDraft, durationMinutes, lastSameRoute, parseAmount,
	returnDraft, returnTemplate, rideFromTemplate, roundTo, sortedRides, suggestedPrices, totals, usdOf, usedValues,
	validateRide, validateTemplate,
} from './rides.js';
import { trafficWorkbook, workbookName } from './xlsx.js';

const KEY = 'traffic-expense.v1';
const COMMON_CURRENCIES = ['VND', 'SAR', 'AED', 'QAR', 'KWD', 'OMR', 'BHD', 'EGP', 'THB', 'SGD', 'MYR', 'IDR', 'JPY', 'KRW', 'CNY', 'INR', 'EUR'];

const app = document.getElementById('app');
let db = loadDb();
let draft = null; // dữ liệu form đang sửa
let draftKey = '';
let pendingDraft = null; // nháp tạo sẵn bởi "Chiều về" / "Nhân bản"

// ---------- dữ liệu ----------

function loadDb() {
	try {
		const d = JSON.parse(localStorage.getItem(KEY));
		if (d && Array.isArray(d.trips)) return d;
	} catch { /* hỏng thì làm mới */ }
	return { version: 1, trips: [], profile: {} };
}

function saveDb() {
	localStorage.setItem(KEY, JSON.stringify(db));
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const findTrip = (id) => db.trips.find((t) => t.id === id);

function todayIso() {
	const d = new Date();
	d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
	return d.toISOString().slice(0, 10);
}

// ---------- định dạng ----------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
	'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const curLabel = (c) => (c === 'VND' ? 'VNĐ' : c);

function num(n, decimals = 2) {
	const min = decimals && !Number.isInteger(roundTo(n, decimals)) ? decimals : 0;
	return new Intl.NumberFormat('vi-VN', { minimumFractionDigits: min, maximumFractionDigits: decimals }).format(n);
}
const money = (n, cur) => `${num(n, currencyDecimals(cur))} ${curLabel(cur)}`;
/** Số đưa vào ô nhập. Có số lẻ thì bỏ dấu ngăn nghìn để "1.500" không bị đọc lại thành 1,5. */
function inputNum(n, decimals) {
	if (n == null) return '';
	if (!decimals) return num(n, 0);
	return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: decimals, useGrouping: false }).format(n);
}

function dateLabel(iso) {
	const [y, m, d] = iso.split('-').map(Number);
	const wd = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(y, m - 1, d).getDay()];
	return `${wd}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}
const shortDate = (iso) => iso.split('-').slice(1).reverse().join('/');

function durationText(r) {
	const m = durationMinutes(r.start, r.finish);
	if (m == null) return '';
	return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m} phút`;
}

// ---------- điều hướng ----------

function go(hash) {
	history.pushState({ depth: (history.state?.depth ?? 0) + 1 }, '', hash);
	render();
}

function replace(hash) {
	history.replaceState({ depth: history.state?.depth ?? 0 }, '', hash);
	render();
}

function back(parent) {
	if ((history.state?.depth ?? 0) > 0) history.back();
	else replace(parent);
}

window.addEventListener('popstate', render);
window.addEventListener('hashchange', render);

const route = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);

let lastHash = null;
function render() {
	const fresh = location.hash !== lastHash;
	lastHash = location.hash;
	const y = window.scrollY;
	renderRoute();
	window.scrollTo(0, fresh ? 0 : y);
}

function renderRoute() {
	const p = route();
	if (p[0] === 'new') return renderTripForm(null);
	if (p[0] === 'trip' && findTrip(p[1])) {
		const trip = findTrip(p[1]);
		if (p[2] === 'edit') return renderTripForm(trip);
		if (p[2] === 'r') return renderRideForm(trip, p[3] === 'new' ? null : p[3]);
		if (p[2] === 'k') return renderTemplateForm(trip, p[3] === 'new' ? null : p[3]);
		if (p[2] === 'bulk') return renderBulk(trip);
		return renderTrip(trip);
	}
	return renderHome();
}

const bar = (title, parent, extra = '') => `<header class="bar">
	${parent ? `<button class="icon-btn" data-act="back" data-parent="${parent}" aria-label="Quay lại">←</button>` : ''}
	<h1>${esc(title)}</h1>${extra}</header>`;

// ---------- màn hình: danh sách chuyến công tác ----------

function totalsLine(trip) {
	const t = totals(trip);
	const parts = Object.entries(t.byCurrency).map(([c, v]) => money(v, c));
	if (t.usd) parts.push(`${num(t.usd)} USD`);
	return parts.join(' · ') || '—';
}

function dateRange(trip) {
	const dates = trip.rides.map((r) => r.date).sort();
	if (!dates.length) return 'Chưa có chuyến đi';
	return dates[0] === dates.at(-1) ? shortDate(dates[0]) : `${shortDate(dates[0])} – ${shortDate(dates.at(-1))}`;
}

function renderHome() {
	draft = null;
	const trips = [...db.trips].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
	const cards = trips.map((t) => `<button class="card trip-card" data-go="#/trip/${t.id}">
			<span class="grow"><b>${esc(t.project)}</b><small>${esc(t.person)} · ${dateRange(t)}</small></span>
			<span class="right"><b>${t.rides.length} chuyến</b><small>${esc(totalsLine(t))}</small></span>
		</button>`).join('');
	app.innerHTML = `
		${bar('Chi phí đi lại')}
		<section class="page">
			${cards || '<p class="empty">Chưa có chuyến công tác nào.<br>Tạo chuyến công tác, ghi từng lần đi taxi rồi xuất file Excel.</p>'}
			<details class="card backup">
				<summary>Sao lưu / chuyển sang máy khác</summary>
				<p class="hint">Dữ liệu chỉ nằm trong trình duyệt của máy này. Tải bản sao lưu để giữ an toàn hoặc mở trên máy khác.</p>
				<div class="row">
					<button class="btn" data-act="backup">Tải bản sao lưu</button>
					<label class="btn">Khôi phục từ file<input type="file" accept=".json,application/json" data-act="restore" hidden></label>
				</div>
			</details>
			<p class="version" id="version"></p>
		</section>
		<button class="fab" data-go="#/new">+ Chuyến công tác</button>`;
	showVersion();
}

// ---------- màn hình: tạo / sửa chuyến công tác ----------

function renderTripForm(trip) {
	const key = `trip:${trip?.id ?? 'new'}`;
	if (draftKey !== key) {
		draftKey = key;
		const last = db.trips.at(-1);
		draft = trip
			? { project: trip.project, person: trip.person, team: trip.team, currencies: [...trip.currencies] }
			: {
				project: '', person: db.profile?.person ?? '', team: db.profile?.team ?? '',
				currencies: last ? [...last.currencies] : ['VND', 'SAR'],
			};
	}
	const shown = [...new Set([...COMMON_CURRENCIES, ...draft.currencies])].filter((c) => c !== 'USD');
	const chips = shown.map((c) => `<label class="chip"><input type="checkbox" data-field="cur" value="${c}"
		${draft.currencies.includes(c) ? 'checked' : ''}><span>${curLabel(c)}</span></label>`).join('');
	const parent = trip ? `#/trip/${trip.id}` : '#/';
	app.innerHTML = `
		${bar(trip ? 'Sửa chuyến công tác' : 'Chuyến công tác mới', parent)}
		<section class="page form">
			<label class="field">Tên dự án / Project's name
				<input type="text" data-field="project" value="${esc(draft.project)}" placeholder="VD: L244A122_Amiral Cogen" autocomplete="off"></label>
			<label class="field">Họ và tên / Name
				<input type="text" data-field="person" value="${esc(draft.person)}" autocomplete="name"></label>
			<label class="field">Phòng / Team
				<input type="text" data-field="team" value="${esc(draft.team)}" placeholder="VD: CS Team"></label>
			<div class="field">Loại tiền trả (mỗi loại một cột trong file, USD luôn có)
				<div class="chips">${chips}</div>
				<button class="link" data-act="add-cur" type="button">+ Loại tiền khác…</button>
			</div>
			<p class="error" id="err"></p>
			<button class="btn primary big" data-act="save-trip">Lưu</button>
			${trip ? '<button class="btn danger" data-act="del-trip">Xóa chuyến công tác này</button>' : ''}
		</section>`;
	if (!trip) app.querySelector('[data-field="project"]').focus();
}

function saveTrip(id) {
	const err = (m) => { document.getElementById('err').textContent = m; };
	if (!draft.project.trim()) return err('Nhập tên dự án.');
	if (!draft.person.trim()) return err('Nhập họ tên.');
	db.profile = { person: draft.person.trim(), team: draft.team.trim() };
	const data = { project: draft.project.trim(), person: draft.person.trim(), team: draft.team.trim(), currencies: draft.currencies };
	let trip = findTrip(id);
	if (trip) Object.assign(trip, data);
	else {
		trip = { id: newId(), createdAt: Date.now(), rides: [], ...data };
		db.trips.push(trip);
	}
	saveDb();
	draft = null;
	draftKey = '';
	if (id) back(`#/trip/${trip.id}`);
	else replace(`#/trip/${trip.id}`);
}

// ---------- màn hình: một chuyến công tác ----------

function rideAmountText(r) {
	const usd = usdOf(r);
	if (r.currency === 'USD') return { main: money(r.amount, 'USD'), sub: '' };
	return { main: money(r.amount, r.currency), sub: usd != null ? `${num(usd)} USD` : 'chưa có USD' };
}

function renderTrip(trip) {
	draft = null;
	draftKey = '';
	const rides = sortedRides(trip);
	let html = '';
	let day = '';
	rides.forEach((r, i) => {
		if (r.date !== day) {
			day = r.date;
			html += `<div class="day"><span>${dateLabel(day)}</span></div>`;
		}
		const a = rideAmountText(r);
		const time = r.start || r.finish ? `${r.start || '?'}–${r.finish || '?'}` : '';
		const meta = [r.means, time, durationText(r), r.km != null ? `${num(r.km, 1)} km` : ''].filter(Boolean).join(' · ');
		html += `<div class="ride">
			<button class="card item" data-go="#/trip/${trip.id}/r/${r.id}">
				<span class="no">${i + 1}</span>
				<span class="grow"><b>${esc(r.from)} → ${esc(r.to)}</b><small>${esc(meta)}</small>
					<small class="note">${esc(r.purpose)}</small></span>
				<span class="right"><b>${a.main}</b><small class="${a.sub === 'chưa có USD' ? 'warn' : ''}">${a.sub}</small></span>
			</button>
			<div class="ride-acts">
				<button class="link" data-act="return" data-id="${r.id}">⇄ Chiều về</button>
				<button class="link" data-act="dup" data-id="${r.id}">⧉ Nhân bản sang hôm sau</button>
			</div>
		</div>`;
	});
	const t = totals(trip);
	const missing = trip.rides.filter((r) => usdOf(r) == null).length;
	app.innerHTML = `
		${bar(trip.project, '#/', `<button class="icon-btn" data-go="#/trip/${trip.id}/edit" aria-label="Sửa">✎</button>`)}
		<div class="summary"><b>${num(t.usd)} USD</b><span>${esc(trip.person)} · ${trip.rides.length} chuyến · ${num(t.km, 1)} km
			${Object.keys(t.byCurrency).length ? `<br>${esc(Object.entries(t.byCurrency).map(([c, v]) => money(v, c)).join(' · '))}` : ''}</span></div>
		<section class="page">
			${templateBlock(trip)}
			${html || '<p class="empty">Chưa có chuyến đi nào.<br>Bấm “+ Thêm chuyến đi” để ghi lần đi taxi đầu tiên.</p>'}
			${trip.rides.length ? `<div class="export">
				${missing ? `<p class="hint warn">${missing} chuyến chưa nhập số USD (ô USD sẽ để trống).</p>` : ''}
				<button class="btn primary" data-act="xlsx">Tải file Excel</button>
				${canShareFiles() ? '<button class="btn" data-act="share">Gửi file Excel…</button>' : ''}
			</div>` : ''}
		</section>
		<button class="fab" data-go="#/trip/${trip.id}/r/new">+ Thêm chuyến đi</button>`;
}

const templatesOf = (trip) => trip.templates ?? [];
const tplName = (t) => `${t.from} → ${t.to}`;

function templateBlock(trip) {
	const list = templatesOf(trip);
	const chips = list.map((t) => `<button class="pill" data-go="#/trip/${trip.id}/k/${t.id}">${esc(tplName(t))}
		<small>${t.start}–${t.finish}</small></button>`).join('');
	return `<div class="card tpl-block">
		<div class="row between"><b>Tuyến mẫu</b><button class="link" data-go="#/trip/${trip.id}/k/new">+ Thêm mẫu</button></div>
		${list.length ? `<div class="pills">${chips}</div>
			<div class="row">
				<button class="btn primary grow" data-act="today">⚡ Hôm nay</button>
				<button class="btn grow" data-go="#/trip/${trip.id}/bulk">Tạo nhiều ngày…</button>
			</div>`
		: '<p class="hint">Tạo mẫu cho tuyến đi lặp lại (VD: Hotel → Site, đi 7:00 ± 10 phút, 10 ± 2 km) để tạo chuyến đi tự động.</p>'}
	</div>`;
}

/** Thêm các chuyến đi mới vào chuyến công tác và lưu. */
function addRides(trip, list) {
	const now = Date.now();
	list.forEach((r, i) => trip.rides.push({ id: newId(), createdAt: now + i, ...r }));
	saveDb();
}

// ---------- màn hình: tuyến mẫu ----------

function tplToDraft(t, trip) {
	const cur = t.currency || trip.currencies[0] || 'USD';
	return {
		from: t.from ?? '', to: t.to ?? '', means: t.means ?? 'Taxi', start: t.start ?? '', finish: t.finish ?? '',
		startPlus: String(t.startPlus ?? 10), finishPlus: String(t.finishPlus ?? 10),
		kmText: inputNum(t.km, 1), kmPlusText: inputNum(t.kmPlus ?? 2, 1), currency: cur,
		priceText: inputNum(t.pricePerKm, cur === 'VND' ? 0 : 2), usdPriceText: inputNum(t.usdPerKm, 3), purpose: t.purpose ?? '',
	};
}

function renderTemplateForm(trip, tplId) {
	const tpl = tplId ? templatesOf(trip).find((t) => t.id === tplId) : null;
	if (tplId && !tpl) return replace(`#/trip/${trip.id}`);
	const key = `tpl:${trip.id}:${tplId ?? 'new'}`;
	if (draftKey !== key || !draft) {
		draftKey = key;
		draft = tplToDraft(tpl ?? pendingDraft ?? {}, trip);
		pendingDraft = null;
	}
	const used = usedValues(db.trips);
	const curs = [...new Set([...trip.currencies, draft.currency, 'USD'])];
	const curOpts = curs.map((c) => `<option value="${c}"${c === draft.currency ? ' selected' : ''}>${curLabel(c)}</option>`).join('');
	const pm = (field, value, unit) => `<span class="pm">±<input type="text" inputmode="decimal" data-field="${field}" value="${esc(value)}">${unit}</span>`;
	app.innerHTML = `
		${bar(tpl ? 'Sửa tuyến mẫu' : 'Tuyến mẫu mới', `#/trip/${trip.id}`)}
		<section class="page form">
			${datalists(used)}
			<div class="route">
				<label class="field">Từ (From)<input type="text" list="dl-places" data-field="from" value="${esc(draft.from)}" autocomplete="off" placeholder="Hotel"></label>
				<button class="icon-btn swap" data-act="swap" type="button" aria-label="Đảo chiều">⇄</button>
				<label class="field">Đến (To)<input type="text" list="dl-places" data-field="to" value="${esc(draft.to)}" autocomplete="off" placeholder="Site"></label>
			</div>
			<label class="field">Phương tiện<input type="text" list="dl-means" data-field="means" value="${esc(draft.means)}" autocomplete="off"></label>
			<div class="field">Giờ đi<div class="row nowrap"><input type="time" data-field="start" value="${draft.start}">${pm('startPlus', draft.startPlus, 'phút')}</div></div>
			<div class="field">Giờ đến<div class="row nowrap"><input type="time" data-field="finish" value="${draft.finish}">${pm('finishPlus', draft.finishPlus, 'phút')}</div></div>
			<div class="field">Quãng đường<div class="row nowrap"><input type="text" inputmode="decimal" data-field="kmText" value="${esc(draft.kmText)}" placeholder="10">km ${pm('kmPlusText', draft.kmPlusText, 'km')}</div></div>
			<div class="field">Giá mỗi km
				<div class="row nowrap"><input type="text" inputmode="decimal" data-field="priceText" value="${esc(draft.priceText)}" placeholder="2,35">
					<select data-field="currency">${curOpts}</select><span class="unit">/km</span></div>
				<div class="row nowrap" id="usd-field" ${draft.currency === 'USD' ? 'hidden' : ''}><input type="text" inputmode="decimal" data-field="usdPriceText" value="${esc(draft.usdPriceText)}" placeholder="0,65">
					<span class="unit">USD/km</span></div>
				<p class="hint" id="price-hint"></p>
			</div>
			<label class="field">Mục đích (để trống = tự sinh)
				<input type="text" data-field="purpose" value="${esc(draft.purpose)}" placeholder="${esc(autoPurpose(draft.from || 'Hotel', draft.to || 'Site'))}"></label>
			<p class="hint" id="tpl-preview"></p>
			<p class="error" id="err"></p>
			<button class="btn primary big" data-act="save-tpl">Lưu mẫu</button>
			${!tpl ? '<button class="btn" data-act="save-tpl-return">Lưu và tạo mẫu chiều về</button>' : ''}
			${tpl ? '<button class="btn danger" data-act="del-tpl">Xóa mẫu này</button>' : ''}
		</section>`;
	updateTemplateHints(trip);
	if (!tpl && !draft.from) app.querySelector('[data-field="from"]').focus();
}

function readTemplate() {
	const opt = (text, d) => (String(text ?? '').trim() === '' ? null : parseAmount(text, d));
	return {
		from: draft.from.trim(), to: draft.to.trim(), means: draft.means.trim(), start: draft.start, finish: draft.finish,
		startPlus: opt(draft.startPlus, 0) ?? 0, finishPlus: opt(draft.finishPlus, 0) ?? 0,
		km: opt(draft.kmText, 1), kmPlus: opt(draft.kmPlusText, 1) ?? 0, currency: draft.currency,
		pricePerKm: opt(draft.priceText, draft.currency === 'VND' ? 0 : 2),
		usdPerKm: draft.currency === 'USD' ? null : opt(draft.usdPriceText, 3), purpose: draft.purpose.trim(),
	};
}

/** Gợi ý giá/km từ chuyến đã nhập cùng tuyến và ví dụ một chuyến tạo từ mẫu. */
function updateTemplateHints(trip) {
	const hint = document.getElementById('price-hint');
	const prev = document.getElementById('tpl-preview');
	if (!hint || !prev) return;
	const s = suggestedPrices(db.trips, draft.from, draft.to, draft.currency);
	hint.innerHTML = s
		? `Từ ${s.count} chuyến đã nhập: ~${num(s.km, 1)} km, ${num(s.pricePerKm, 2)} ${curLabel(draft.currency)}/km${s.usdPerKm != null ? `, ${num(s.usdPerKm, 3)} USD/km` : ''}
			<button class="link" data-act="use-suggest" type="button">Dùng số này</button>`
		: '';
	const t = readTemplate();
	if (validateTemplate(t)) {
		prev.textContent = '';
		return;
	}
	const lo = rideFromTemplate(t, todayIso(), () => 0);
	const hi = rideFromTemplate(t, todayIso(), () => 0.9999);
	const usd = lo.usd != null ? `, ${num(lo.usd)}–${num(hi.usd)} USD` : '';
	prev.textContent = `Mỗi chuyến: đi ${lo.start}–${hi.start}, đến ${lo.finish}–${hi.finish}, ${num(lo.km, 1)}–${num(hi.km, 1)} km, `
		+ `${num(lo.amount, 0)}–${num(hi.amount, 0)} ${curLabel(t.currency)}${usd}.`;
}

function saveTemplate(trip, tplId, thenReturn) {
	const data = readTemplate();
	const problem = validateTemplate(data);
	if (problem) {
		document.getElementById('err').textContent = problem;
		return;
	}
	trip.templates ??= [];
	let tpl = trip.templates.find((t) => t.id === tplId);
	if (tpl) Object.assign(tpl, data);
	else {
		tpl = { id: newId(), ...data };
		trip.templates.push(tpl);
	}
	if (!trip.currencies.includes(data.currency) && data.currency !== 'USD') trip.currencies.push(data.currency);
	saveDb();
	draft = null;
	draftKey = '';
	if (thenReturn) {
		pendingDraft = returnTemplate(tpl);
		toast('Đã lưu. Nhập giờ cho chiều về.');
		render();
		app.querySelector('[data-field="start"]')?.focus();
		return;
	}
	toast('Đã lưu mẫu.');
	back(`#/trip/${trip.id}`);
}

// ---------- màn hình: tạo nhiều ngày ----------

const WEEKDAYS = [[1, 'T2'], [2, 'T3'], [3, 'T4'], [4, 'T5'], [5, 'T6'], [6, 'T7'], [0, 'CN']];

function renderBulk(trip) {
	const key = `bulk:${trip.id}`;
	if (draftKey !== key || !draft) {
		draftKey = key;
		const last = sortedRides(trip).at(-1)?.date;
		const from = last ? addDays(last, 1) : todayIso();
		draft = { from, to: addDays(from, 6), skip: [...(trip.skipDays ?? [])], tpls: templatesOf(trip).map((t) => t.id) };
	}
	const tplChips = templatesOf(trip).map((t) => `<label class="chip"><input type="checkbox" data-field="bt" value="${t.id}"
		${draft.tpls.includes(t.id) ? 'checked' : ''}><span>${esc(tplName(t))} · ${t.start}</span></label>`).join('');
	const dayChips = WEEKDAYS.map(([d, n]) => `<label class="chip"><input type="checkbox" data-field="skip" value="${d}"
		${draft.skip.includes(d) ? 'checked' : ''}><span>${n}</span></label>`).join('');
	app.innerHTML = `
		${bar('Tạo nhiều ngày', `#/trip/${trip.id}`)}
		<section class="page form">
			<div class="grid2">
				<label class="field">Từ ngày<input type="date" data-field="from" value="${draft.from}"></label>
				<label class="field">Đến ngày<input type="date" data-field="to" value="${draft.to}"></label>
			</div>
			<div class="field">Tuyến mẫu<div class="chips">${tplChips}</div></div>
			<div class="field">Bỏ qua các ngày nghỉ<div class="chips">${dayChips}</div></div>
			<p class="hint" id="bulk-count"></p>
			<button class="btn primary big" data-act="bulk-create">Tạo</button>
		</section>`;
	updateBulkCount(trip);
}

function bulkList(trip) {
	const tpls = templatesOf(trip).filter((t) => draft.tpls.includes(t.id));
	return bulkRides(trip, tpls, draft.from, draft.to, draft.skip);
}

function updateBulkCount(trip) {
	const el = document.getElementById('bulk-count');
	if (!el) return;
	const n = bulkList(trip).length;
	el.textContent = n
		? `Sẽ tạo ${n} chuyến đi (ngày đã có chuyến cùng tuyến được bỏ qua). Giờ, km và tiền được random theo mẫu, sửa lại được từng dòng.`
		: 'Không có chuyến nào để tạo trong khoảng ngày này.';
	el.classList.toggle('warn', !n);
}

function datalists(used) {
	const uniq = (list) => list.filter((v, i, a) => a.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i);
	return `<datalist id="dl-means">${uniq(used.means.concat(['Taxi', 'Bus', 'Train', 'Grab', 'Uber', 'Careem']))
		.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
		<datalist id="dl-places">${uniq(used.places.concat(['Home', 'Airport', 'Hotel', 'Site', 'Office']))
		.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`;
}

// ---------- màn hình: thêm / sửa một chuyến đi ----------

function toDraft(r, trip) {
	return {
		date: r.date, means: r.means ?? '', from: r.from ?? '', to: r.to ?? '', start: r.start ?? '', finish: r.finish ?? '',
		kmText: inputNum(r.km, 1), currency: r.currency || trip.currencies[0] || 'USD',
		amountText: inputNum(r.amount, currencyDecimals(r.currency || 'USD')), usdText: inputNum(r.usd, 2),
		purpose: r.purpose ?? '', purposeAuto: r.purposeAuto ?? !r.purpose,
	};
}

function newRideDraft(trip) {
	const rides = sortedRides(trip);
	const prev = rides.at(-1);
	return toDraft({
		date: prev?.date ?? todayIso(), means: prev?.means ?? 'Taxi', currency: prev?.currency ?? trip.currencies[0],
		purposeAuto: true,
	}, trip);
}

function renderRideForm(trip, rideId) {
	const ride = rideId ? trip.rides.find((r) => r.id === rideId) : null;
	if (rideId && !ride) return replace(`#/trip/${trip.id}`);
	const key = `ride:${trip.id}:${rideId ?? 'new'}`;
	if (draftKey !== key || !draft) {
		draftKey = key;
		if (ride) draft = toDraft(ride, trip);
		else if (pendingDraft) draft = toDraft(pendingDraft, trip);
		else draft = newRideDraft(trip);
		pendingDraft = null;
	}
	const used = usedValues(db.trips);
	const curs = [...new Set([...trip.currencies, draft.currency, 'USD'])];
	const curOpts = curs.map((c) => `<option value="${c}"${c === draft.currency ? ' selected' : ''}>${curLabel(c)}</option>`).join('');
	app.innerHTML = `
		${bar(ride ? 'Sửa chuyến đi' : 'Thêm chuyến đi', `#/trip/${trip.id}`)}
		<section class="page form">
			${datalists(used)}
			${templatesOf(trip).length ? `<div class="field">Điền từ tuyến mẫu (random)<div class="pills">${templatesOf(trip)
		.map((t) => `<button class="pill" data-act="tpl-fill" data-id="${t.id}" type="button">${esc(tplName(t))}</button>`).join('')}</div></div>` : ''}
			<div class="grid2">
				<label class="field">Ngày<input type="date" data-field="date" value="${draft.date}"></label>
				<label class="field">Phương tiện<input type="text" list="dl-means" data-field="means" value="${esc(draft.means)}" autocomplete="off"></label>
			</div>
			<div class="route">
				<label class="field">Từ (From)<input type="text" list="dl-places" data-field="from" value="${esc(draft.from)}" autocomplete="off" placeholder="Hotel"></label>
				<button class="icon-btn swap" data-act="swap" type="button" aria-label="Đảo chiều">⇄</button>
				<label class="field">Đến (To)<input type="text" list="dl-places" data-field="to" value="${esc(draft.to)}" autocomplete="off" placeholder="Site"></label>
			</div>
			<p class="hint" id="last-route"></p>
			<div class="grid3">
				<label class="field">Giờ đi<input type="time" data-field="start" value="${draft.start}"></label>
				<label class="field">Giờ đến<input type="time" data-field="finish" value="${draft.finish}"></label>
				<label class="field">Km<input type="text" inputmode="decimal" data-field="kmText" value="${esc(draft.kmText)}" placeholder="30,8"></label>
			</div>
			<div class="field">Số tiền
				<div class="row nowrap">
					<input class="amount" type="text" inputmode="decimal" data-field="amountText" value="${esc(draft.amountText)}" placeholder="0">
					<select data-field="currency">${curOpts}</select>
				</div>
			</div>
			<label class="field" id="usd-field" ${draft.currency === 'USD' ? 'hidden' : ''}>Quy ra USD
				<input type="text" inputmode="decimal" data-field="usdText" value="${esc(draft.usdText)}" placeholder="để trống nếu chưa biết"></label>
			<label class="field">Mục đích (Purpose)
				<input type="text" data-field="purpose" value="${esc(draft.purpose)}">
				<button class="link" data-act="auto-purpose" type="button" ${draft.purposeAuto ? 'hidden' : ''}>↺ Tự sinh theo From / To</button></label>
			<p class="error" id="err"></p>
			<button class="btn primary big" data-act="save-ride">Lưu</button>
			${!ride ? '<button class="btn" data-act="save-ride-return">Lưu và thêm chiều về</button>' : ''}
			${ride ? '<button class="btn danger" data-act="del-ride">Xóa chuyến đi này</button>' : ''}
		</section>`;
	updateRouteHint(trip, rideId);
	if (!ride && !draft.from) app.querySelector('[data-field="from"]').focus();
}

function updateRouteHint(trip, rideId) {
	const el = document.getElementById('last-route');
	if (!el) return;
	const last = lastSameRoute(db.trips, draft.from, draft.to, rideId);
	if (!last) {
		el.innerHTML = '';
		return;
	}
	const bits = [last.km != null ? `${num(last.km, 1)} km` : '', money(last.amount, last.currency),
		last.currency !== 'USD' && last.usd != null ? `${num(last.usd)} USD` : ''].filter(Boolean).join(' · ');
	el.innerHTML = `Lần trước (${shortDate(last.date)}): ${esc(bits)} <button class="link" data-act="use-last" data-id="${last.id}" type="button">Dùng số này</button>`;
}

function readRide() {
	const dec = currencyDecimals(draft.currency);
	const opt = (text, d) => (String(text).trim() === '' ? null : parseAmount(text, d));
	return {
		date: draft.date, means: draft.means.trim(), from: draft.from.trim(), to: draft.to.trim(),
		start: draft.start, finish: draft.finish, km: opt(draft.kmText, 1),
		currency: draft.currency, amount: parseAmount(draft.amountText, dec),
		usd: draft.currency === 'USD' ? null : opt(draft.usdText, 2),
		purpose: draft.purpose.trim() || autoPurpose(draft.from, draft.to), purposeAuto: draft.purposeAuto,
	};
}

function saveRide(trip, rideId, thenReturn) {
	const data = readRide();
	const problem = validateRide(data);
	if (problem) {
		document.getElementById('err').textContent = problem;
		return;
	}
	if (data.km != null) data.km = roundTo(data.km, 1);
	if (data.usd != null) data.usd = roundTo(data.usd, 2);
	data.amount = roundTo(data.amount, currencyDecimals(data.currency));
	let ride = trip.rides.find((r) => r.id === rideId);
	if (ride) Object.assign(ride, data);
	else {
		ride = { id: newId(), createdAt: Date.now(), ...data };
		trip.rides.push(ride);
	}
	if (!trip.currencies.includes(data.currency) && data.currency !== 'USD') trip.currencies.push(data.currency);
	saveDb();
	draft = null;
	draftKey = '';
	if (thenReturn) {
		pendingDraft = returnDraft(ride);
		toast('Đã lưu. Nhập chiều về.');
		render();
		return;
	}
	toast('Đã lưu.');
	back(`#/trip/${trip.id}`);
}

// ---------- xuất file ----------

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function canShareFiles() {
	try {
		return !!navigator.canShare?.({ files: [new File(['x'], 'x.xlsx', { type: XLSX_TYPE })] });
	} catch {
		return false;
	}
}

function downloadBlob(blob, filename) {
	const a = document.createElement('a');
	a.href = URL.createObjectURL(blob);
	a.download = filename;
	document.body.append(a);
	a.click();
	setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

function backupDb() {
	const blob = new Blob([JSON.stringify({ ...db, exportedAt: new Date().toISOString() }, null, 1)], { type: 'application/json' });
	downloadBlob(blob, `chi-phi-di-lai-sao-luu-${todayIso()}.json`);
}

async function restoreDb(file) {
	try {
		const data = JSON.parse(await file.text());
		const trips = Array.isArray(data?.trips) ? data.trips : null;
		const ok = trips && trips.every((t) => t && t.id && t.project && Array.isArray(t.rides) && Array.isArray(t.currencies));
		if (!ok) return toast('File không đúng định dạng sao lưu.');
		const dup = trips.filter((t) => findTrip(t.id)).length;
		const msg = `Khôi phục ${trips.length} chuyến công tác?${dup ? `\n${dup} chuyến đã có ở máy này sẽ được thay bằng bản trong file.` : ''}`;
		if (!confirm(msg)) return;
		for (const t of trips) {
			const i = db.trips.findIndex((x) => x.id === t.id);
			if (i >= 0) db.trips[i] = t;
			else db.trips.push(t);
		}
		if (data.profile && !db.profile?.person) db.profile = data.profile;
		saveDb();
		toast('Đã khôi phục.');
		render();
	} catch {
		toast('Không đọc được file.');
	}
}

// ---------- sự kiện ----------

let toastTimer = 0;
function toast(msg) {
	const el = document.getElementById('toast');
	el.textContent = msg;
	el.hidden = false;
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}

function currentTrip() {
	const p = route();
	return p[0] === 'trip' ? findTrip(p[1]) : null;
}
const currentRideId = () => (route()[3] === 'new' ? null : route()[3]);

function setField(name, value) {
	const el = app.querySelector(`[data-field="${name}"]`);
	if (el) el.value = value;
}

function refreshPurpose() {
	if (!draft.purposeAuto) {
		const p = app.querySelector('[data-field="purpose"]');
		if (p && route()[2] === 'k') p.placeholder = autoPurpose(draft.from || 'Hotel', draft.to || 'Site');
		return;
	}
	draft.purpose = autoPurpose(draft.from, draft.to);
	setField('purpose', draft.purpose);
}

app.addEventListener('click', async (ev) => {
	const el = ev.target.closest('[data-go],[data-replace],[data-act]');
	if (!el || el.disabled || el.tagName === 'INPUT') return;
	if (el.dataset.go) return go(el.dataset.go);
	const act = el.dataset.act;
	const trip = currentTrip();
	switch (act) {
	case 'back': draft = null; draftKey = ''; back(el.dataset.parent); break;
	case 'backup': backupDb(); break;
	case 'add-cur': {
		const code = prompt('Nhập mã tiền 3 chữ cái (VD: ZAR, BRL).')?.trim().toUpperCase();
		if (!code) break;
		if (!/^[A-Z]{3}$/.test(code)) { toast('Mã tiền phải gồm đúng 3 chữ cái.'); break; }
		if (code !== 'USD' && !draft.currencies.includes(code)) draft.currencies.push(code);
		render();
		break;
	}
	case 'save-trip': saveTrip(trip?.id); break;
	case 'del-trip':
		if (confirm(`Xóa "${trip.project}" và ${trip.rides.length} chuyến đi? Không hoàn tác được.`)) {
			db.trips = db.trips.filter((t) => t !== trip);
			saveDb();
			draft = null;
			draftKey = '';
			replace('#/');
		}
		break;
	case 'return':
	case 'dup': {
		const r = trip.rides.find((x) => x.id === el.dataset.id);
		pendingDraft = act === 'return' ? returnDraft(r) : duplicateDraft(r);
		draftKey = '';
		go(`#/trip/${trip.id}/r/new`);
		break;
	}
	case 'swap':
		[draft.from, draft.to] = [draft.to, draft.from];
		setField('from', draft.from);
		setField('to', draft.to);
		refreshPurpose();
		updateRouteHint(trip, currentRideId());
		updateTemplateHints(trip);
		break;
	case 'use-last': {
		const last = db.trips.flatMap((t) => t.rides).find((r) => r.id === el.dataset.id);
		if (!last) break;
		Object.assign(draft, {
			means: draft.means || last.means, kmText: inputNum(last.km, 1), currency: last.currency,
			amountText: inputNum(last.amount, currencyDecimals(last.currency)), usdText: inputNum(last.usd, 2),
		});
		if (!trip.currencies.includes(last.currency) && last.currency !== 'USD') trip.currencies.push(last.currency);
		render();
		break;
	}
	case 'auto-purpose':
		draft.purposeAuto = true;
		refreshPurpose();
		el.hidden = true;
		break;
	case 'save-ride': saveRide(trip, currentRideId(), false); break;
	case 'tpl-fill': {
		const t = templatesOf(trip).find((x) => x.id === el.dataset.id);
		const r = rideFromTemplate(t, draft.date || todayIso());
		Object.assign(draft, toDraft(r, trip));
		render();
		break;
	}
	case 'today': {
		const list = bulkRides(trip, templatesOf(trip), todayIso(), todayIso());
		if (!list.length) { toast('Hôm nay đã có đủ các chuyến theo mẫu.'); break; }
		addRides(trip, list);
		toast(`Đã tạo ${list.length} chuyến cho hôm nay.`);
		render();
		break;
	}
	case 'bulk-create': {
		const list = bulkList(trip);
		if (!list.length) break;
		trip.skipDays = [...draft.skip];
		addRides(trip, list);
		draft = null;
		draftKey = '';
		toast(`Đã tạo ${list.length} chuyến đi.`);
		back(`#/trip/${trip.id}`);
		break;
	}
	case 'save-tpl': saveTemplate(trip, route()[3] === 'new' ? null : route()[3], false); break;
	case 'save-tpl-return': saveTemplate(trip, null, true); break;
	case 'del-tpl':
		if (confirm('Xóa tuyến mẫu này? Các chuyến đi đã tạo vẫn giữ nguyên.')) {
			trip.templates = templatesOf(trip).filter((t) => t.id !== route()[3]);
			saveDb();
			draft = null;
			draftKey = '';
			back(`#/trip/${trip.id}`);
		}
		break;
	case 'use-suggest': {
		const sg = suggestedPrices(db.trips, draft.from, draft.to, draft.currency);
		if (!sg) break;
		if (!draft.kmText) draft.kmText = inputNum(sg.km, 1);
		draft.priceText = inputNum(sg.pricePerKm, draft.currency === 'VND' ? 0 : 2);
		if (sg.usdPerKm != null) draft.usdPriceText = inputNum(sg.usdPerKm, 3);
		render();
		break;
	}
	case 'save-ride-return': saveRide(trip, null, true); break;
	case 'del-ride':
		if (confirm('Xóa chuyến đi này?')) {
			trip.rides = trip.rides.filter((r) => r.id !== currentRideId());
			saveDb();
			draft = null;
			draftKey = '';
			back(`#/trip/${trip.id}`);
		}
		break;
	case 'xlsx':
		downloadBlob(new Blob([trafficWorkbook(trip)], { type: XLSX_TYPE }), workbookName(trip));
		break;
	case 'share': {
		const file = new File([trafficWorkbook(trip)], workbookName(trip), { type: XLSX_TYPE });
		try {
			await navigator.share({ files: [file], title: workbookName(trip) });
		} catch (e) {
			if (e?.name !== 'AbortError') toast('Không gửi được, hãy dùng "Tải file Excel".');
		}
		break;
	}
	default:
	}
});

app.addEventListener('input', (ev) => {
	const f = ev.target.dataset.field;
	if (!f || !draft || ['cur', 'skip', 'bt'].includes(f) || ev.target.tagName === 'SELECT') return;
	draft[f] = ev.target.value;
	const trip = currentTrip();
	if (route()[2] === 'k') updateTemplateHints(trip);
	if (route()[2] === 'bulk') return updateBulkCount(trip);
	if (f === 'from' || f === 'to') {
		refreshPurpose();
		updateRouteHint(currentTrip(), currentRideId());
	}
	if (f === 'purpose') {
		draft.purposeAuto = false;
		const btn = app.querySelector('[data-act="auto-purpose"]');
		if (btn) btn.hidden = false;
	}
});

app.addEventListener('change', (ev) => {
	const t = ev.target;
	if (t.dataset.act === 'restore' && t.files?.[0]) return restoreDb(t.files[0]);
	if (!draft) return;
	if (t.dataset.field === 'cur') {
		draft.currencies = t.checked ? [...draft.currencies, t.value] : draft.currencies.filter((c) => c !== t.value);
	}
	if (t.dataset.field === 'currency') {
		draft.currency = t.value;
		document.getElementById('usd-field').hidden = t.value === 'USD';
		updateTemplateHints(currentTrip());
	}
	if (t.dataset.field === 'date') draft.date = t.value;
	if (t.dataset.field === 'skip' || t.dataset.field === 'bt') {
		const key = t.dataset.field === 'skip' ? 'skip' : 'tpls';
		const v = key === 'skip' ? Number(t.value) : t.value;
		draft[key] = t.checked ? [...draft[key], v] : draft[key].filter((x) => x !== v);
	}
	if (route()[2] === 'bulk') updateBulkCount(currentTrip());
	if (['start', 'finish'].includes(t.dataset.field)) draft[t.dataset.field] = t.value;
});

// Enter trong ô nhập = bấm Lưu
app.addEventListener('keydown', (ev) => {
	if (ev.key !== 'Enter' || ev.target.tagName !== 'INPUT') return;
	const btn = app.querySelector('[data-act="save-ride"],[data-act="save-trip"],[data-act="save-tpl"]');
	if (btn) {
		ev.preventDefault();
		btn.click();
	}
});

// ---------- khởi động ----------

if (!history.state) history.replaceState({ depth: 0 }, '', location.hash || '#/');
render();
navigator.storage?.persist?.().catch(() => {});
const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && secure) {
	const hadController = !!navigator.serviceWorker.controller;
	navigator.serviceWorker.register('sw.js').then((reg) => {
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') reg.update().catch(() => {});
		});
	}).catch(() => {});
	navigator.serviceWorker.addEventListener('controllerchange', () => {
		if (!hadController) return;
		const el = document.getElementById('update');
		el.hidden = false;
		el.onclick = () => location.reload();
	});
}

async function showVersion() {
	const el = document.getElementById('version');
	if (!el) return;
	try {
		const key = (await caches.keys()).find((k) => k.startsWith('traffic-expense-'));
		el.textContent = `Phiên bản ${key ? key.replace('traffic-expense-', '') : 'chưa cài offline'}`;
	} catch {
		el.textContent = '';
	}
}
