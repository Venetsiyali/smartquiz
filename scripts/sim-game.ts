/**
 * O'yin simulyatori: xona ochadi, N ta bot kiradi, har savolga javob beradi, savolni yopadi va keyingisiga o'tadi.
 * Server tomonidagi mantiqni (ball, ketma-ketlik, jamoa) tekshirish uchun — brauzer kerak emas.
 *
 *   npx tsx scripts/sim-game.ts --mode order [--players 8] [--base http://localhost:3000] [--team 2] [--keep]
 *
 * --mode: classic | truefalse | order | match | blitz | anagram
 * --keep: xonani oxirigacha o'ynamaydi — PIN chiqaradi (brauzerdan qo'shilib qo'lda sinash uchun)
 */
import { SAMPLE_QUESTIONS } from './sim-samples';

const arg = (n: string, d?: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : d; };
const BASE = arg('base', 'http://localhost:3000')!;
const MODE = arg('mode', 'classic')!;
const PLAYERS = Number(arg('players', '6'));
const TEAMS = Number(arg('team', '0'));
const KEEP = process.argv.includes('--keep');

async function api(path: string, body?: unknown) {
    const res = await fetch(`${BASE}/api/game/${path}`, body === undefined ? { cache: 'no-store' } : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
}

const problems: string[] = [];
const check = (ok: boolean, msg: string) => { if (!ok) problems.push(msg); };

/** Bot "mahorati": 0-bot doim to'g'ri, oxirgisi doim noto'g'ri, qolganlari aralash */
function skill(i: number) { return i === 0 ? 1 : i === PLAYERS - 1 ? 0 : (i % 3 === 0 ? 0.4 : 0.75); }

(async () => {
    const questions = SAMPLE_QUESTIONS[MODE];
    if (!questions) throw new Error(`Noma'lum rejim: ${MODE}`);

    const created = await api('create', { quizTitle: `SIM ${MODE}`, questions, teamMode: TEAMS > 0, teamCount: TEAMS || undefined });
    const pin: string = created.data.pin;
    check(created.status === 200 && !!pin, `create: ${created.status} ${JSON.stringify(created.data)}`);
    if (TEAMS > 0) {
        const ts = await api('team-setup', { pin, teamCount: TEAMS });
        check(ts.status === 200, `team-setup: ${ts.status}`);
    }
    console.log(`PIN ${pin} · rejim ${MODE} · ${PLAYERS} bot${TEAMS ? ` · ${TEAMS} jamoa` : ''}`);

    const bots = Array.from({ length: PLAYERS }, (_, i) => ({ id: `bot-${pin}-${i}`, nick: `Bot${i + 1}`, i }));
    await Promise.all(bots.map(b => api('join', { pin, playerId: b.id, nickname: b.nick, avatar: '🤖' }).then(r =>
        check(r.status === 200, `join ${b.nick}: ${r.status} ${JSON.stringify(r.data)}`))));

    if (KEEP) { console.log(`Xona tayyor. Brauzerda /play orqali ${pin} bilan kiring, keyin: npx tsx scripts/sim-game.ts ... ni qayta ishga tushiring.`); return; }

    const st = await api('start', { pin });
    check(st.status === 200, `start: ${st.status} ${JSON.stringify(st.data)}`);

    for (let qi = 0; qi < questions.length; qi++) {
        const state = (await api(`state?pin=${pin}`)).data;
        const q = state.currentQuestion;
        check(state.status === 'question' && q?.questionIndex === qi, `${qi + 1}-savol ochilmadi: ${state.status} idx=${q?.questionIndex}`);
        if (!q) break;
        const src = questions[qi];

        const results = await Promise.all(bots.map(async b => {
            const good = Math.random() < skill(b.i) || b.i === 0;
            const bad = b.i === PLAYERS - 1;
            const body: Record<string, unknown> = { pin, playerId: b.id };
            switch (q.type) {
                case 'order': {
                    // Server bloklarni tasodifiy ID bilan yuboradi; to'g'ri tartibni matn bo'yicha tiklaymiz
                    const items: { id: string; text: string }[] = q.items;
                    check(!('correctOptions' in q), "order: savolda javob oshkor bo'lmasligi kerak");
                    const correct = src.options.map((t: string) => items.find(it => it.text === t)!.id);
                    if (bad) {
                        // eski format / soxta ID — rad etilishi kerak
                        const cheat = await api('answer', { pin, playerId: b.id, submittedOrder: [0, 1, 2, 3] });
                        check(cheat.status === 400, `order: eski formatdagi javob qabul qilindi (${cheat.status})`);
                        const fake = await api('answer', { pin, playerId: b.id, order: correct.map(() => 'xxx') });
                        check(fake.status === 400, `order: soxta ID qabul qilindi (${fake.status})`);
                    }
                    const oneSwap = [...correct]; [oneSwap[0], oneSwap[1]] = [oneSwap[1], oneSwap[0]];
                    body.order = bad ? [...correct].reverse() : good ? correct : oneSwap;
                    break;
                }
                case 'match':
                    // Hozirgi API: natijani mijoz o'zi hisoblab yuboradi — "aldovchi" bot ataylab katta ball yuboradi
                    body.matchResult = bad
                        ? { totalPairs: q.pairs.length, completedMs: 1000, mistakes: 0, cleanSweep: true, points: 999999 }
                        : { totalPairs: q.pairs.length, completedMs: 8000, mistakes: good ? 0 : 2, cleanSweep: good, points: good ? 900 : 300 };
                    break;
                case 'anagram':
                    body.anagramAnswer = good && !bad ? src.options[0] : 'XXXX';
                    body.anagramHintsUsed = 0;
                    body.anagramCompletedMs = bad ? 1 : 5000; // "aldovchi" bot vaqtni 1 ms deb yuboradi
                    break;
                default: {
                    const correctIdx = src.correctOptions[0];
                    // ko'p tanlovli savolda server variantlarni aralashtiradi — to'g'ri variantni matn bo'yicha topamiz
                    const idx = q.options.indexOf(src.options[correctIdx]);
                    body.optionIndex = good && !bad ? idx : (idx + 1) % q.options.length;
                }
            }
            const r = await api('answer', body);
            return { b, status: r.status, result: r.data.result };
        }));
        results.forEach(r => check(r.status === 200, `${qi + 1}-savol ${r.b.nick}: answer ${r.status}`));

        await api('end-question', { pin, questionIndex: qi });
        const after = (await api(`state?pin=${pin}`)).data;
        check(after.status === 'leaderboard', `${qi + 1}-savol yopilmadi: ${after.status}`);
        console.log(`  ${qi + 1}. ${q.type}: ` + results.map(r => `${r.b.nick}=${r.result?.correct ? '✓' : (r.result?.fraction ?? 0) > 0 ? '½' : '✗'}${r.result?.points ?? '?'}`).join(' '));
        await api('next', { pin, fromIndex: qi });
    }

    const end = (await api(`state?pin=${pin}`)).data;
    check(end.status === 'ended', `o'yin tugamadi: ${end.status}`);
    console.log('Yakuniy reyting:', (end.leaderboard ?? []).map((e: any) => `${e.nickname} ${e.score}`).join(', '));
    if (TEAMS > 0) {
        const teams = end.teams ?? [];
        console.log('Jamoalar:', JSON.stringify(teams));
    }
    console.log(problems.length ? `\n❌ ${problems.length} muammo:\n - ${problems.join('\n - ')}` : '\n✅ Server oqimi xatosiz');
})().catch(e => { console.error('XATO:', e); process.exit(1); });
