import { NextResponse } from 'next/server';
import { pusherServer } from '@/lib/pusher';
import { withRoom, finishQuestion, ANSWER_GRACE_MS } from '@/lib/gameState';
import { recordAnswerStats } from '@/lib/questionBank/stats';

/**
 * Savolni yopish.
 * - O'qituvchi "o'tkazib yuborish" bosganda: { pin, questionIndex } — vaqtidan oldin ham yopadi.
 * - Vaqt tugaganda istalgan mijoz (o'qituvchi yoki o'quvchi): { pin, questionIndex, onTimeout: true } —
 *   server o'z soati bo'yicha muddat o'tganini tekshiradi; o'tmagan bo'lsa hech narsa qilmaydi.
 * questionIndex mos kelmasa (eski savolning kechikkan so'rovi) — e'tiborsiz qoldiriladi.
 */
export async function POST(req: Request) {
    const { pin, questionIndex, onTimeout }: { pin: string; questionIndex?: number; onTimeout?: boolean } = await req.json();

    let result;
    try {
        result = await withRoom(pin, room => {
            if (!room) return null;
            if (questionIndex !== undefined && (questionIndex !== room.currentQuestionIndex || room.status !== 'question')) {
                return { stale: true as const };
            }
            if (onTimeout && room.status === 'question' && room.questionDeadline
                && Date.now() < room.questionDeadline + ANSWER_GRACE_MS) {
                return { early: true as const, retryInMs: room.questionDeadline + ANSWER_GRACE_MS - Date.now() };
            }
            const question = room.questions[room.currentQuestionIndex];
            const answered = room.answeredPlayerIds.length;
            const correct = room.questionStats?.index === room.currentQuestionIndex ? room.questionStats.correct : 0;
            const { firstEnd, payload } = finishQuestion(room);
            return { question, firstEnd, answered, correct, payload };
        });
    } catch (err: any) {
        return NextResponse.json({ error: err?.message || 'Server band' }, { status: 503 });
    }

    if (!result) return NextResponse.json({ error: "O'yin topilmadi" }, { status: 400 });
    if ('stale' in result) return NextResponse.json({ ok: true, stale: true });
    if ('early' in result) return NextResponse.json({ ok: true, early: true, retryInMs: result.retryInMs });

    await pusherServer.trigger(`game-${pin}`, 'question-end', result.payload);

    // Ombordagi ko'p tanlovli savol bo'lsa — natijani statistikaga yozamiz
    if (result.firstEnd && (result.question.type ?? 'multiple') === 'multiple') {
        await recordAnswerStats(result.question.text, result.answered, result.correct);
    }

    return NextResponse.json({ ok: true, ended: true });
}
