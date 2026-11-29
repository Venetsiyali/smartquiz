import type { GameModule } from './types';
import { speedPoints, shuffled } from './scoring';

/**
 * Mantiqiy zanjir: 3–7 ta blokni to'g'ri ketma-ketlikka qo'yish.
 * Savol formati: options — TO'G'RI tartibdagi matnlar, optionImages — ixtiyoriy rasmlar.
 *
 * Ball: "eng kam ko'chirish" bo'yicha. Joyida turgan bloklar = eng uzun o'suvchi qism ketma-ketlik (LIS);
 * qolganlarini ko'chirish kerak. fraction = 1 − ko'chirishlar / (n − 1).
 * Masalan, 5 blokdan bittasi boshqa joyda — 0.75; teskari tartib — 0.
 * Vaqt tugaganda faqat o'quvchi o'zi qo'ygan bloklar (placed) hisoblanadi — qo'yilmaganlari "ko'chirilishi kerak"
 * deb sanaladi, aks holda hech narsa qilmagan o'quvchi aralash tartibdagi tasodifiy mosliklar uchun ball olardi.
 */
export interface OrderPrepared {
    shown: number[];   // o'quvchiga ko'rsatilgan tartib (asl indekslar)
    ids: string[];     // asl indeks → tasodifiy ID (javobdan tartibni taxmin qilib bo'lmasin)
}

const randomId = () => 'b' + Math.random().toString(36).slice(2, 9);

/** Eng uzun qat'iy o'suvchi qism ketma-ketlik a'zolarining pozitsiyalari */
export function lisPositions(seq: number[]): Set<number> {
    const n = seq.length;
    const len = Array(n).fill(1);
    const prev = Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
        for (let j = 0; j < i; j++) {
            if (seq[j] < seq[i] && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prev[i] = j; }
        }
    }
    let best = 0;
    for (let i = 1; i < n; i++) if (len[i] > len[best]) best = i;
    const out = new Set<number>();
    for (let i = n > 0 ? best : -1; i !== -1; i = prev[i]) out.add(i);
    return out;
}

export function orderFraction(seq: number[], placed = seq.length): number {
    const n = seq.length;
    if (n <= 1) return placed >= n ? 1 : 0;
    const moves = n - lisPositions(seq.slice(0, placed)).size;
    return Math.max(0, 1 - moves / (n - 1));
}

export interface OrderSubmission { seq: number[]; placed: number }

export const orderModule: GameModule<OrderPrepared, OrderSubmission> = {
    prepare: q => {
        const idx = q.options.map((_, i) => i);
        let shown = shuffled(idx);
        // Tasodifan to'g'ri (yoki deyarli to'g'ri) tartib chiqmasin
        for (let t = 0; t < 8 && idx.length > 2 && orderFraction(shown) > 0.5; t++) shown = shuffled(idx);
        return { shown, ids: idx.map(() => randomId()) };
    },

    publicPayload: (q, p) => ({
        items: p.shown.map(i => ({ id: p.ids[i], text: q.options[i], imageUrl: q.optionImages?.[i] || null })),
        // Proyektor uchun (aralash tartibda — javob emas)
        options: p.shown.map(i => q.options[i]),
    }),

    parse: (body, q, p) => {
        const order = body.order;
        if (!Array.isArray(order) || order.length !== q.options.length) return null;
        const seq = order.map(id => p.ids.indexOf(String(id)));
        if (seq.some(i => i < 0) || new Set(seq).size !== seq.length) return null;
        // placed — o'quvchi zanjirga o'zi qo'ygan bloklar soni (vaqt tugaganda < n). Kamaytirish faqat o'ziga zarar.
        const placed = body.placed === undefined ? seq.length : Number(body.placed);
        if (!Number.isInteger(placed) || placed < 0 || placed > seq.length) return null;
        return { seq, placed };
    },

    grade: (q, _p, { seq, placed }, ctx) => {
        const fraction = orderFraction(seq, placed);
        const inPlace = lisPositions(seq.slice(0, placed));
        return {
            fraction,
            points: speedPoints(fraction, ctx.elapsedMs, ctx.timeLimitMs, ctx.streakIfCorrect, 0.5),
            streakFire: fraction >= 1 && ctx.elapsedMs < ctx.timeLimitMs * 0.4,
            bucket: fraction >= 1 ? 'full' : fraction > 0 ? 'partial' : 'zero',
            review: {
                mine: seq.slice(0, placed).map((i, pos) => ({ text: q.options[i], imageUrl: q.optionImages?.[i] || null, ok: inPlace.has(pos) })),
                correctItems: q.options.map((text, i) => ({ text, imageUrl: q.optionImages?.[i] || null })),
                explanation: q.explanation || null,
            },
        };
    },

    reveal: q => ({
        options: q.options,
        correctOptions: q.options.map((_, i) => i),
        optionImages: q.optionImages || null,
        explanation: q.explanation || null,
    }),
};
