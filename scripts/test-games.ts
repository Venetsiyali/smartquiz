/**
 * O'yin modullarining ballash testlari (server tomoni). Har bir qayta qurilgan o'yin shu yerga test qo'shadi.
 *   npm run test:games
 */
import assert from 'node:assert/strict';
import { speedPoints } from '@/lib/games/scoring';
import { getModule } from '@/lib/games';
import { orderFraction, lisPositions } from '@/lib/games/order';
import type { Question } from '@/lib/gameState';

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
    try { fn(); passed++; } catch (e: any) { failures.push(`${name}: ${e?.message ?? e}`); }
}

const ctx = (elapsedMs: number, streakIfCorrect = 1, timeLimitMs = 20_000) => ({ elapsedMs, timeLimitMs, streakIfCorrect });

// ── Umumiy ball shkalasi ──
test('speedPoints: darhol to\'liq to\'g\'ri = 1000', () => assert.equal(speedPoints(1, 0, 20_000, 1), 1000));
test('speedPoints: oxirgi soniyada = 200', () => assert.equal(speedPoints(1, 20_000, 20_000, 1), 200));
test('speedPoints: noto\'g\'ri = 0', () => assert.equal(speedPoints(0, 0, 20_000, 1), 0));
test('speedPoints: yarim to\'g\'ri — mutanosib', () => assert.equal(speedPoints(0.5, 0, 20_000, 1), 500));
test('speedPoints: 3 ketma-ket ×1.2', () => assert.equal(speedPoints(1, 0, 20_000, 3), 1200));
test('speedPoints: qisman javobga ketma-ketlik bonusi yo\'q', () => assert.equal(speedPoints(0.5, 0, 20_000, 5), 500));
test('speedPoints: vaqtdan oshsa ham manfiy emas', () => assert.equal(speedPoints(1, 99_000, 20_000, 1), 200));

// ── Klassik ──
const mcq: Question = { id: 'q', type: 'multiple', text: 'Q', options: ['a', 'b', 'c', 'd'], correctOptions: [2], timeLimit: 20, explanation: 'izoh' };
const classic = getModule('multiple')!;
test('classic: to\'g\'ri variant', () => {
    const g = classic.grade(mcq, null, 2, ctx(0));
    assert.equal(g.fraction, 1); assert.equal(g.points, 1000); assert.equal(g.bucket, '2');
});
test('classic: noto\'g\'ri variant', () => assert.equal(classic.grade(mcq, null, 1, ctx(0)).fraction, 0));
test('classic: yaroqsiz javob rad etiladi', () => {
    assert.equal(classic.parse({ optionIndex: 7 }, mcq, null), null);
    assert.equal(classic.parse({ optionIndex: '1' }, mcq, null), null);
    assert.equal(classic.parse({}, mcq, null), null);
    assert.equal(classic.parse({ optionIndex: 3 }, mcq, null), 3);
});
test('classic: savol yuborilganda to\'g\'ri javob yo\'q', () => {
    const p = classic.publicPayload(mcq, null);
    assert.ok(!('correctOptions' in p) && !('explanation' in p));
});
test('classic: truefalse ham shu modul', () => assert.equal(getModule('truefalse'), classic));

// ── Mantiqiy zanjir ──
const ordQ: Question = { id: 'o', type: 'order', text: 'Tartib', options: ['A', 'B', 'C', 'D', 'E'], correctOptions: [0, 1, 2, 3, 4], timeLimit: 30, explanation: 'izoh' };
const order = getModule('order')!;
test("order: to'g'ri tartib = 1", () => assert.equal(orderFraction([0, 1, 2, 3, 4]), 1));
test("order: teskari tartib = 0", () => assert.equal(orderFraction([4, 3, 2, 1, 0]), 0));
test("order: bitta blok siljigan = 0.75", () => assert.equal(orderFraction([1, 2, 3, 4, 0]), 0.75));
test("order: qo'shni ikkitasi almashgan = 0.75", () => assert.equal(orderFraction([1, 0, 2, 3, 4]), 0.75));
test("order: LIS pozitsiyalari", () => assert.deepEqual([...lisPositions([1, 2, 3, 4, 0])].sort(), [0, 1, 2, 3]));
test("order: aralashtirish to'g'ri tartibni bermaydi", () => {
    for (let k = 0; k < 200; k++) {
        const p = order.prepare(ordQ);
        assert.ok(orderFraction(p.shown) <= 0.5, `shown=${p.shown}`);
        assert.equal(new Set(p.ids).size, 5);
    }
});
test("order: payloadda javob yo'q, ID lar tasodifiy", () => {
    const p = order.prepare(ordQ);
    const pub = order.publicPayload(ordQ, p) as any;
    assert.ok(!('correctOptions' in pub) && !('explanation' in pub));
    assert.equal(pub.items.length, 5);
    assert.ok(pub.items.every((it: any) => !/^\d+$/.test(it.id)));
});
test("order: parse — to'liq va takrorsiz permutatsiya", () => {
    const p = order.prepare(ordQ);
    assert.deepEqual(order.parse({ order: p.ids }, ordQ, p), { seq: [0, 1, 2, 3, 4], placed: 5 });
    assert.deepEqual(order.parse({ order: p.ids, placed: 2 }, ordQ, p), { seq: [0, 1, 2, 3, 4], placed: 2 });
    assert.equal(order.parse({ order: p.ids, placed: 9 }, ordQ, p), null);
    assert.equal(order.parse({ order: p.ids, placed: 1.5 }, ordQ, p), null);
    assert.equal(order.parse({ order: p.ids.slice(0, 4) }, ordQ, p), null);
    assert.equal(order.parse({ order: [p.ids[0], p.ids[0], p.ids[2], p.ids[3], p.ids[4]] }, ordQ, p), null);
    assert.equal(order.parse({ order: ['a', 'b', 'c', 'd', 'e'] }, ordQ, p), null);
    assert.equal(order.parse({ submittedOrder: [0, 1, 2, 3, 4] }, ordQ, p), null);
});
test("order: ball — to'liq darhol 1000, oxirida 500, qisman mutanosib", () => {
    assert.equal(order.grade(ordQ, null, { seq: [0, 1, 2, 3, 4], placed: 5 }, ctx(0, 1, 30_000)).points, 1000);
    assert.equal(order.grade(ordQ, null, { seq: [0, 1, 2, 3, 4], placed: 5 }, ctx(30_000, 1, 30_000)).points, 500);
    const g = order.grade(ordQ, null, { seq: [1, 0, 2, 3, 4], placed: 5 }, ctx(0, 1, 30_000));
    assert.equal(g.points, 750); assert.equal(g.bucket, 'partial');
    assert.equal(order.grade(ordQ, null, { seq: [4, 3, 2, 1, 0], placed: 5 }, ctx(0, 1, 30_000)).bucket, 'zero');
});
test("order: review — joyida turganlar belgilanadi", () => {
    const r = order.grade(ordQ, null, { seq: [1, 2, 3, 4, 0], placed: 5 }, ctx(0)).review as any;
    assert.deepEqual(r.mine.map((m: any) => m.ok), [true, true, true, true, false]);
    assert.equal(r.correctItems[0].text, 'A');
    assert.ok(!('correct' in r), 'review asosiy maydonni bosib ketmasin');
});
test("order: hech narsa qo'ymagan o'quvchi ball olmaydi", () => {
    assert.equal(orderFraction([0, 1, 2, 3, 4], 0), 0);
    const g = order.grade(ordQ, null, { seq: [0, 1, 2, 3, 4], placed: 0 }, ctx(30_000, 1, 30_000));
    assert.equal(g.points, 0); assert.deepEqual((g.review as any).mine, []);
});
test("order: chala zanjir — faqat qo'yilganlar hisoblanadi", () => {
    assert.equal(orderFraction([0, 1, 2, 3, 4], 2), 0.25);  // 2 ta to'g'ri qo'yilgan, 3 tasi qo'yilmagan
    assert.equal(orderFraction([0, 1, 2, 3, 4], 4), 0.75);
});

console.log(`✅ ${passed} ta test o'tdi` + (failures.length ? `\n❌ ${failures.length} ta xato:\n - ${failures.join('\n - ')}` : ''));
if (failures.length) process.exit(1);
