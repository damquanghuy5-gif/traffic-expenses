import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import {
	addDays, autoPurpose, duplicateDraft, durationMinutes, lastSameRoute, localCurrencies, parseAmount, returnDraft,
	sortedRides, totals, usedValues, validateRide, rideFromTemplate, bulkRides, validateTemplate, returnTemplate,
	suggestedPrices, roundFare,
} from '../rides.js';
import { trafficWorkbook, workbookName } from '../xlsx.js';

let seq = 0;
const ride = (o) => ({
	id: `r${++seq}`, createdAt: seq, means: 'Taxi', currency: 'SAR', usd: null, km: null, start: '', finish: '', ...o,
});

const sample = () => ({
	id: 't1',
	project: 'L244A122_Amiral Cogen',
	person: 'Đàm Quang Huy',
	team: 'CS Team',
	currencies: ['VND', 'SAR'],
	rides: [
		ride({ date: '2026-10-03', from: 'Site', to: 'Hotel', start: '16:58', finish: '18:10', km: 29.2, amount: 68, usd: 19, purpose: 'Go from site to hotel' }),
		ride({ date: '2026-10-01', from: 'Home', to: 'Airport', start: '17:00', finish: '17:40', km: 32, currency: 'VND', amount: 297000, usd: 11, purpose: 'Mr Huy go from home to airport' }),
		ride({ date: '2026-10-02', from: 'Airport', to: 'Hotel', start: '4:37', finish: '5:54', km: 103, amount: 207, usd: 58, purpose: 'Go from airport to hotel' }),
		ride({ date: '2026-10-03', from: 'Hotel', to: 'Site', start: '05:14', finish: '05:54', km: 30.8, amount: 72, usd: 20, purpose: 'Go from hotel to site' }),
		ride({ date: '2026-10-01', from: 'Home', to: 'Airport', start: '17:00', finish: '17:40', km: 67, currency: 'VND', amount: 684000, usd: 25, purpose: 'Mr Bang go from home to airport' }),
	],
});

test('parseAmount reads Vietnamese and English styles', () => {
	assert.equal(parseAmount('297.000', 0), 297000);
	assert.equal(parseAmount('297,000', 0), 297000);
	assert.equal(parseAmount('30,8', 1), 30.8);
	assert.equal(parseAmount('30.8', 1), 30.8);
	assert.equal(parseAmount('72,5', 2), 72.5);
	assert.ok(Number.isNaN(parseAmount('abc', 2)));
});

test('rides sort by date, then start time, then entry order', () => {
	const order = sortedRides(sample()).map((r) => r.purpose);
	assert.deepEqual(order, [
		'Mr Huy go from home to airport', 'Mr Bang go from home to airport', 'Go from airport to hotel',
		'Go from hotel to site', 'Go from site to hotel',
	]);
});

test('auto purpose lowercases generic places only', () => {
	assert.equal(autoPurpose('Hotel', 'Site'), 'Go from hotel to site');
	assert.equal(autoPurpose('Hotel', 'Riyadh Office'), 'Go from hotel to Riyadh Office');
	assert.equal(autoPurpose('', ''), '');
});

test('return trip swaps places and clears numbers', () => {
	const r = sample().rides[3];
	const back = returnDraft(r);
	assert.equal(back.from, 'Site');
	assert.equal(back.to, 'Hotel');
	assert.equal(back.date, r.date);
	assert.equal(back.amount, null);
	assert.equal(back.purpose, 'Go from site to hotel');
});

test('duplicate moves to the next day and keeps numbers', () => {
	const d = duplicateDraft(sample().rides[3]);
	assert.equal(d.date, '2026-10-04');
	assert.equal(d.amount, 72);
	assert.equal(d.id, undefined);
	assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('route memory finds the latest ride on the same route', () => {
	const t = sample();
	t.rides.push(ride({ date: '2026-10-04', from: 'hotel', to: 'SITE', km: 30.6, amount: 72 }));
	assert.equal(lastSameRoute([t], 'Hotel', 'Site').km, 30.6);
	assert.equal(lastSameRoute([t], 'Hotel', 'Mall'), null);
	const used = usedValues([t]);
	assert.ok(used.places.includes('Airport'));
	assert.equal(used.places.filter((p) => p.toLowerCase() === 'hotel').length, 1);
});

test('totals and currencies', () => {
	const t = sample();
	t.rides.push(ride({ date: '2026-10-05', from: 'Hotel', to: 'Mall', currency: 'USD', amount: 12.5 }));
	const sum = totals(t);
	assert.equal(sum.km, 262);
	assert.equal(sum.byCurrency.VND, 981000);
	assert.equal(sum.byCurrency.SAR, 347);
	assert.equal(sum.usd, 145.5);
	t.rides.push(ride({ date: '2026-10-06', from: 'A', to: 'B', currency: 'AED', amount: 30 }));
	assert.deepEqual(localCurrencies(t), ['VND', 'SAR', 'AED']);
});

test('validation and duration', () => {
	assert.equal(validateRide({ date: '2026-10-01', means: 'Taxi', from: 'A', to: 'B', amount: 0 }), 'Số tiền phải lớn hơn 0.');
	assert.equal(validateRide({ date: '2026-10-01', means: 'Taxi', from: 'A', to: 'B', amount: 5, currency: 'SAR' }), null);
	assert.equal(durationMinutes('23:40', '00:20'), 40);
	assert.equal(durationMinutes('5:14', '5:54'), 40);
});

test('workbook has the sample layout', () => {
	const bytes = trafficWorkbook(sample());
	assert.equal(bytes[0], 0x50); // "PK"
	const text = new TextDecoder().decode(bytes);
	for (const s of ['Traffic Expenses description', 'Name / Họ và Tên', 'Đàm Quang Huy', 'CS Team', 'L244A122_Amiral Cogen',
		'>VNĐ<', '>SAR<', '>USD<', '>Distance<', '>Purpose<', '>Total<', 'F7:G7', 'I7:K7', 'mmmm d, yyyy', 'SUM(K9:K13)']) {
		assert.ok(text.includes(s), `missing ${s}`);
	}
	assert.equal(workbookName(sample()), 'Traffic expenses_L244A122_Amiral Cogen_Đàm Quang Huy.xlsx');
	if (process.env.XLSX_OUT) writeFileSync(process.env.XLSX_OUT, bytes);
});

const tpl = (o) => ({
	id: 'k1', from: 'Hotel', to: 'Site', means: 'Taxi', start: '07:00', startPlus: 10, finish: '08:00', finishPlus: 10,
	km: 10, kmPlus: 2, currency: 'SAR', pricePerKm: 2.35, usdPerKm: 0.65, purpose: '', ...o,
});

test('template rides stay inside the ranges', () => {
	for (let i = 0; i < 300; i++) {
		const r = rideFromTemplate(tpl(), '2026-10-03');
		assert.ok(r.start >= '06:50' && r.start <= '07:10', r.start);
		assert.ok(r.finish >= '07:50' && r.finish <= '08:10', r.finish);
		assert.ok(r.km >= 8 && r.km <= 12, String(r.km));
		assert.equal(r.amount, Math.round(r.km * 2.35));
		assert.equal(r.usd, Math.round(r.km * 0.65));
		assert.equal(r.purpose, 'Go from hotel to site');
		assert.equal(validateRide(r), null);
	}
	const lo = rideFromTemplate(tpl(), '2026-10-03', () => 0);
	assert.deepEqual([lo.start, lo.finish, lo.km], ['06:50', '07:50', 8]);
	const vnd = rideFromTemplate(tpl({ currency: 'VND', pricePerKm: 9300 }), '2026-10-03', () => 0.5);
	assert.equal(vnd.amount % 1000, 0);
});

test('finish is kept after start', () => {
	const r = rideFromTemplate(tpl({ start: '07:00', startPlus: 30, finish: '07:10', finishPlus: 0 }), '2026-10-03', () => 0.999);
	assert.ok(durationMinutes(r.start, r.finish) >= 5);
});

test('bulk creation skips rest days and existing rides', () => {
	const t = sample();
	t.rides = [ride({ date: '2026-10-05', from: 'hotel', to: 'site', amount: 70 })];
	const back = tpl({ id: 'k2', from: 'Site', to: 'Hotel', start: '17:00', finish: '18:00' });
	// 01/10/2026 là thứ Năm; bỏ thứ Sáu (5)
	const out = bulkRides(t, [back, tpl()], '2026-10-01', '2026-10-05', [5]);
	assert.equal(out.length, 7); // 4 ngày × 2 tuyến - 1 đã có
	assert.ok(!out.some((r) => r.date === '2026-10-02'));
	assert.deepEqual(out.slice(0, 2).map((r) => r.from), ['Hotel', 'Site']); // sáng trước, chiều sau
	assert.deepEqual(bulkRides(t, [tpl()], '2026-10-05', '2026-10-01'), []);
});

test('template helpers', () => {
	assert.equal(validateTemplate(tpl()), null);
	assert.ok(validateTemplate(tpl({ kmPlus: 10 })));
	const r = returnTemplate(tpl());
	assert.deepEqual([r.from, r.to, r.start, r.km], ['Site', 'Hotel', '', 10]);
	const s = suggestedPrices([sample()], 'hotel', 'site', 'SAR');
	assert.equal(s.count, 1);
	assert.equal(s.pricePerKm, 2.34);
	assert.equal(roundFare(297400, 'VND'), 297000);
});
