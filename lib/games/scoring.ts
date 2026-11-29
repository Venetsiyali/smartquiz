/**
 * Umumiy ball shkalasi (barcha o'yinlar uchun bir xil — turlar aralashsa ham adolatli):
 * to'liq to'g'ri va darhol javob = 1000, to'liq to'g'ri va oxirgi soniyada = 200; qisman to'g'ri — mutanosib.
 * 3+ ketma-ket to'liq to'g'ri javobda ×1.2.
 */
export function speedPoints(fraction: number, elapsedMs: number, timeLimitMs: number, streakIfCorrect: number, minShare = 0.2): number {
    if (!(fraction > 0)) return 0;
    const speed = Math.max(0, Math.min(1, 1 - elapsedMs / timeLimitMs));
    // minShare — oxirgi soniyada ham olinadigan ulush (o'ylashni talab qiladigan o'yinlarda kattaroq)
    const base = 1000 * (minShare + (1 - minShare) * speed);
    const mult = fraction >= 1 && streakIfCorrect >= 3 ? 1.2 : 1;
    return Math.round(base * Math.min(1, fraction) * mult);
}

/** Fisher–Yates (yangi massiv) */
export function shuffled<T>(arr: T[]): T[] {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}
