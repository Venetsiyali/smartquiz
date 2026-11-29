import { NextResponse } from 'next/server';
import { triggerAll, type PusherEvent } from '@/lib/pusher';
import {
    withRoom, type GameRoom, ANSWER_GRACE_MS, finishQuestion,
    calculateBlitzScore, calculateAnagramScore, getLeaderboard, recalcTeamScores, getTeamLeaderboard,
} from '@/lib/gameState';
import { getModule } from '@/lib/games';
import { recordAnswerStats } from '@/lib/questionBank/stats';

interface MatchResultBody {
    totalPairs: number;
    completedMs: number;
    mistakes: number;
    cleanSweep: boolean;
    points: number;
}

interface AnswerBody {
    pin: string;
    playerId: string;
    optionIndex?: number;        // MCQ / TrueFalse / Blitz
    submittedOrder?: number[];   // Order (eski) — o'quvchiga ko'rsatilgan tartibdagi pozitsiyalar
    matchResult?: MatchResultBody; // Match (eski)
    anagramAnswer?: string;      // Anagram (eski)
    anagramHintsUsed?: number;
    anagramCompletedMs?: number;
    [key: string]: unknown;      // yangi modullar o'z maydonlarini yuboradi
}

interface Outcome {
    status: number;
    body: Record<string, unknown>;
    events: PusherEvent[];
    stats?: { text: string; answered: number; correct: number };
}

export async function POST(req: Request) {
    const body: AnswerBody = await req.json();
    const { pin, playerId } = body;

    let outcome: Outcome;
    try {
        outcome = await withRoom(pin, room => processAnswer(room, body));
    } catch (err: any) {
        return NextResponse.json({ error: err?.message || 'Server band' }, { status: 503 });
    }

    // Pusher qulfdan tashqarida — qulf qisqa bo'lsin, boshqa o'quvchilar kutib qolmasin
    // Pusher yoki statistika xatosi javobni buzmasin — javob allaqachon saqlangan, natija HTTP orqali qaytadi
    if (outcome.events.length > 0) await triggerAll(outcome.events).catch(err => console.error('answer pusher:', err));
    if (outcome.stats) await recordAnswerStats(outcome.stats.text, outcome.stats.answered, outcome.stats.correct).catch(() => {});

    return NextResponse.json(outcome.body, { status: outcome.status });

    function processAnswer(room: GameRoom | null, b: AnswerBody): Outcome {
        if (!room || room.status !== 'question') {
            return { status: 400, body: { error: 'Savol aktiv emas' }, events: [] };
        }
        if (room.answeredPlayerIds.includes(playerId)) {
            // Qayta urinish (masalan, birinchi javob kelmay qolgan bo'lsa) — saqlangan natijani qaytaramiz
            const last = room.players.find(p => p.id === playerId)?.lastResult;
            const result = last && last.q === room.currentQuestionIndex ? last.data : undefined;
            return { status: 400, body: { error: 'Allaqachon javob bergansiz', result }, events: [] };
        }

        // O'yinchi xonada bo'lmasa (masalan, eski ID bilan) — javobni "hisobga olindi" deb belgilamaymiz,
        // aks holda u hech qayerda yozilmay yo'qolib ketardi
        const player = room.players.find(p => p.id === playerId);
        if (!player) {
            return { status: 409, body: { error: "Siz bu o'yinda topilmadingiz — PIN orqali qayta kiring", rejoin: true }, events: [] };
        }

        const question = room.questions[room.currentQuestionIndex];
        const now = Date.now();
        // Vaqt tugagandan keyin kelgan javob qabul qilinmaydi (tarmoq kechikishi uchun ozgina zaxira bilan)
        if (room.questionDeadline && now > room.questionDeadline + ANSWER_GRACE_MS) {
            return { status: 400, body: { error: 'Vaqt tugadi', late: true }, events: [] };
        }
        const elapsed = Math.max(0, now - (room.questionStartTime || now));
        const totalMs = question.timeLimit * 1000;
        const remaining = Math.max(0, totalMs - elapsed);
        const qType = question.type || 'multiple';
        const events: PusherEvent[] = [];
        const mod = getModule(qType);

        let points = 0;
        let fraction = 0;
        let streakFire = false;
        let bucket: string | undefined;
        let resultExtra: Record<string, unknown> = {};

        if (mod) {
            // ── Yangi modullar: javob va ball faqat serverda ──
            const sub = mod.parse(b, question, room.prepared);
            if (sub === null) return { status: 400, body: { error: "Javob formati noto'g'ri" }, events: [] };
            const g = mod.grade(question, room.prepared, sub, {
                elapsedMs: elapsed, timeLimitMs: totalMs, streakIfCorrect: player.streak + 1,
            });
            fraction = Math.max(0, Math.min(1, g.fraction));
            points = g.points;
            streakFire = !!g.streakFire;
            bucket = g.bucket;
            resultExtra = g.review;
        } else {
            // ── Eski turlar (qayta qurilguncha) ──
            const legacy = legacyGrade(room, b, elapsed, remaining, totalMs, player.streak);
            fraction = legacy.isCorrect ? 1 : 0;
            points = legacy.points;
            streakFire = legacy.streakFire;
            resultExtra = legacy.extra;
        }

        const isCorrect = fraction >= 1;
        if (isCorrect) {
            player.streak += 1;
            if (player.streak > player.longestStreak) player.longestStreak = player.streak;
        } else {
            player.streak = 0;
        }
        if (!mod && qType === 'blitz') {
            points = calculateBlitzScore(isCorrect, player.streak, elapsed, totalMs);
            streakFire = isCorrect && player.streak >= 3;
        }

        player.score += points;
        player.totalAnswers += 1;
        player.totalResponseMs += elapsed;
        if (!(player.fastestAnswerMs > 0) || elapsed < player.fastestAnswerMs) player.fastestAnswerMs = elapsed;
        if (isCorrect) player.correctCount += 1;

        if (room.questionStats?.index !== room.currentQuestionIndex) {
            room.questionStats = { index: room.currentQuestionIndex, correct: 0, answered: 0, fractionSum: 0, counts: {} };
        }
        const qs = room.questionStats;
        if (isCorrect) qs.correct += 1;
        qs.answered = (qs.answered ?? 0) + 1;
        qs.fractionSum = (qs.fractionSum ?? 0) + fraction;
        if (bucket !== undefined) { qs.counts ??= {}; qs.counts[bucket] = (qs.counts[bucket] ?? 0) + 1; }
        room.answeredPlayerIds.push(playerId);

        // O'quvchining o'z natijasi — eng birinchi yuboriladi; HTTP javobida ham qaytadi va saqlanadi
        const resultData: Record<string, unknown> = {
            correct: isCorrect,
            fraction,
            points,
            totalScore: player.score,
            streak: player.streak,
            streakFire,
            questionType: qType,
            ...resultExtra,
        };
        player.lastResult = { q: room.currentQuestionIndex, data: resultData };
        events.push({ channel: `player-${playerId}`, name: 'answer-result', data: resultData });

        // Jamoa rejimi
        if (qType !== 'anagram' && room.teamMode && room.teams) {
            const team = room.teams.find(t => t.id === player.teamId);
            if (team) {
                if (!team.answeredTotal.includes(playerId)) team.answeredTotal.push(playerId);
                if (isCorrect && !team.answeredCorrectly.includes(playerId)) team.answeredCorrectly.push(playerId);
                if (!isCorrect && !(team.shieldActiveUntil > Date.now())) {
                    team.health = Math.max(0, team.health - 10);
                }
                const teamMembers = room.players.filter(p => p.teamId === team.id);
                const allCorrect = teamMembers.every(p => team.answeredCorrectly.includes(p.id));
                const allAnswered = teamMembers.every(p => team.answeredTotal.includes(p.id));
                const combo = allAnswered && allCorrect && teamMembers.length > 0;
                if (combo) {
                    team.comboCount += 1;
                    teamMembers.forEach(p => { p.score += 100; });
                }
                recalcTeamScores(room);
                events.push({
                    channel: `game-${pin}`,
                    name: 'team-update',
                    data: {
                        teams: getTeamLeaderboard(room.teams),
                        triggeredBy: { playerId, teamId: team.id, correct: isCorrect },
                        combo: combo ? { teamId: team.id, bonus: 100 } : null,
                    },
                });
            }
        }

        // Faqat o'qituvchi ekraniga — hammaga yuborilsa har javob N ta Pusher xabari sarflardi
        events.push({
            channel: `host-${pin}`,
            name: 'player-answered',
            data: {
                playerId, isCorrect, fraction, currentCorrectCount: player.correctCount, score: player.score,
                answeredCount: room.answeredPlayerIds.length, totalPlayers: room.players.length,
            },
        });

        let stats: Outcome['stats'];
        if (!mod && qType === 'blitz') {
            // Blitz (eski): savolni taymer yakunlaydi — faqat poyga paneli yangilanadi
            events.push({
                channel: `game-${pin}`,
                name: 'blitz-answer-update',
                data: { leaderboard: getLeaderboard(room.players), answeredCount: room.answeredPlayerIds.length, totalPlayers: room.players.length },
            });
        } else if (room.answeredPlayerIds.length >= room.players.length && room.players.length > 0) {
            // Hamma javob berdi — savolni yakunlaymiz
            const { payload } = finishQuestion(room);
            if (qType === 'multiple') {
                stats = { text: question.text, answered: room.answeredPlayerIds.length, correct: qs.correct };
            }
            events.push({ channel: `game-${pin}`, name: 'question-end', data: payload });
        }

        return { status: 200, body: { ok: true, result: resultData }, events, stats };
    }
}

/** Hali qayta qurilmagan turlar uchun avvalgi ballash (2–5-bosqichlarda olib tashlanadi). */
function legacyGrade(room: GameRoom, b: AnswerBody, elapsed: number, remaining: number, totalMs: number, streak: number) {
    const question = room.questions[room.currentQuestionIndex];
    const qType = question.type || 'multiple';
    let isCorrect = false;
    let points = 0;
    let streakFire = false;
    let extra: Record<string, unknown> = {};

    if (qType === 'anagram') {
        const correctWord = (question.options[0] || '').toUpperCase();
        isCorrect = String(b.anagramAnswer ?? '').toUpperCase() === correctWord;
        const hintsUsed = Number(b.anagramHintsUsed ?? 0);
        points = calculateAnagramScore(isCorrect, correctWord.length, elapsed, totalMs, hintsUsed);
        streakFire = isCorrect && hintsUsed === 0 && elapsed < 15000;
        extra = { correctWord, explanation: question.explanation || null };
    } else if (qType === 'match' && b.matchResult) {
        isCorrect = !!b.matchResult.cleanSweep;
        points = Math.max(0, Math.min(Number(b.matchResult.points) || 0, 1500));
        streakFire = isCorrect && b.matchResult.completedMs < 20000;
        extra = { matchResult: b.matchResult, explanation: question.explanation || null, options: [], correctOptions: [] };
    } else if (qType === 'order' && b.submittedOrder) {
        const submittedOriginal = b.submittedOrder.map(i => room.currentOrder?.[i] ?? i);
        const correct = question.correctOptions;
        const correctCount = submittedOriginal.reduce((acc, val, idx) => acc + (val === correct[idx] ? 1 : 0), 0);
        const pct = correctCount / correct.length;
        isCorrect = pct === 1;
        points = Math.round(pct * 1000) + (isCorrect ? Math.round((remaining / totalMs) * 200) : 0);
        streakFire = isCorrect && elapsed < 10000;
        extra = {
            correctOptions: question.correctOptions, explanation: question.explanation || null,
            options: question.options, optionImages: question.optionImages || null,
            submittedOrder: submittedOriginal, shownOrder: room.currentOrder ?? null,
        };
    } else {
        isCorrect = question.correctOptions.includes(b.optionIndex ?? -1);
        extra = {
            correctOptions: question.correctOptions, explanation: question.explanation || null,
            options: question.options, selectedOption: b.optionIndex ?? -1,
        };
    }
    void streak;
    return { isCorrect, points, streakFire, extra };
}
