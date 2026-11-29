/**
 * O'yin modullarining ballash testlari (server tomoni). Har bir qayta qurilgan o'yin shu yerga test qo'shadi.
 *   npm run test:games
 */
import assert from 'node:assert/strict';
import { speedPoints } from '@/lib/games/scoring';
import { getModule } from '@/lib/games';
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

console.log(`✅ ${passed} ta test o'tdi` + (failures.length ? `\n❌ ${failures.length} ta xato:\n - ${failures.join('\n - ')}` : ''));
if (failures.length) process.exit(1);
