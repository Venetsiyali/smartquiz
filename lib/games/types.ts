import type { Question } from '@/lib/gameState';

/**
 * Har bir o'yin turi shu interfeysni amalga oshiradi. Asosiy qoida: to'g'ri javob va ball FAQAT serverda.
 * - prepare: savol ochilganda bir marta (aralashtirish, yashirin ID'lar) — natija xonada saqlanadi
 * - publicPayload: o'quvchi va proyektorga yuboriladigan qism (javobsiz!)
 * - parse: o'quvchi yuborgan javobni tekshirib, ichki ko'rinishga o'tkazadi (yaroqsiz bo'lsa null)
 * - grade: ballash (fraction 0..1 — qanchalik to'g'ri; points — ball)
 * - reveal: savol yopilganda hammaga ko'rsatiladigan to'g'ri javob
 */
export interface GradeContext {
    elapsedMs: number;      // server vaqti bo'yicha javobgacha o'tgan vaqt
    timeLimitMs: number;
    streakIfCorrect: number; // to'liq to'g'ri bo'lsa o'quvchining yangi ketma-ketligi
}

export interface GradeResult {
    fraction: number;                 // 0..1
    points: number;
    streakFire?: boolean;
    bucket?: string;                  // statistika uchun (masalan, tanlangan variant)
    review: Record<string, unknown>;  // o'quvchining o'z natijasi ekrani uchun
}

export interface GameModule<Prepared = unknown, Submission = unknown> {
    prepare(q: Question): Prepared;
    publicPayload(q: Question, prepared: Prepared): Record<string, unknown>;
    parse(body: Record<string, unknown>, q: Question, prepared: Prepared): Submission | null;
    grade(q: Question, prepared: Prepared, sub: Submission, ctx: GradeContext): GradeResult;
    reveal(q: Question, prepared: Prepared): Record<string, unknown>;
}
