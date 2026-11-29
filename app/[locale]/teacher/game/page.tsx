'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { getPusherClient } from '@/lib/pusherClient';
import { serverNow, syncServerClock } from '@/lib/serverClock';
import confetti from 'canvas-confetti';
import { motion } from 'framer-motion';
import { useSubscription } from '@/lib/subscriptionContext';
import BlitzRaceBar from '@/components/BlitzRaceBar';
import TeamRaceTrack, { type TeamData } from '@/components/TeamRaceTrack';
import ReportQuestionButton from '@/components/bank/ReportQuestionButton';
import HostQuestionView, { type HostQuestion } from '@/components/host/HostQuestionView';
import HostRevealView, { type QuestionEndData } from '@/components/host/HostRevealView';

interface LeaderboardEntry { nickname: string; avatar: string; score: number; streak: number; rank: number; }
interface QuestionPayload extends HostQuestion { questionStartTime?: number; deadline?: number; }
interface QuestionEndPayload extends QuestionEndData { leaderboard: LeaderboardEntry[]; teams?: TeamData[] | null; }
interface Badge { nickname: string; avatar: string; badge: string; icon: string; desc: string; }

const RANK_ICONS = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
const RANK_COLORS = ['#FFD600', '#C0C0C0', '#CD7F32', ...Array(7).fill('rgba(255,255,255,0.25)')];
const AUTO_NEXT_SECONDS = 8;

function fireConfetti() {
    const end = Date.now() + 3500;
    const colors = ['#0056b3', '#FFD600', '#00E676', '#FF1744', '#ffffff'];
    (function frame() {
        confetti({ particleCount: 5, angle: 60, spread: 55, origin: { x: 0 }, colors });
        confetti({ particleCount: 5, angle: 120, spread: 55, origin: { x: 1 }, colors });
        if (Date.now() < end) requestAnimationFrame(frame);
    })();
}

const post = (path: string, body: unknown) => fetch(`/api/game/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}).then(r => r.json().catch(() => ({}))).catch(() => ({}));

/**
 * O'qituvchi (proyektor) ekrani. Holat har doim serverdan tiklanadi — sahifa yangilansa, internet uzilsa yoki
 * Pusher xabari yo'qolsa ham o'yin davom etadi. Taymer server vaqti bo'yicha; vaqt tugaganda savolni server
 * o'z soati bo'yicha tekshirib yopadi.
 */
export default function TeacherGamePage() {
    const router = useRouter();
    const { isPro } = useSubscription();
    const [pin, setPin] = useState('');
    const [phase, setPhase] = useState<'loading' | 'question' | 'leaderboard' | 'badges'>('loading');
    const [question, setQuestion] = useState<QuestionPayload | null>(null);
    const [questionEnd, setQuestionEnd] = useState<QuestionEndPayload | null>(null);
    const [badges, setBadges] = useState<Badge[]>([]);
    const [finalLeaderboard, setFinalLeaderboard] = useState<LeaderboardEntry[]>([]);
    const [timeLeft, setTimeLeft] = useState(0);
    const [answered, setAnswered] = useState({ count: 0, total: 0 });
    const [blitzLeaderboard, setBlitzLeaderboard] = useState<LeaderboardEntry[]>([]);
    const [teams, setTeams] = useState<TeamData[]>([]);
    const [teamCombo, setTeamCombo] = useState<{ teamId: string; bonus: number } | null>(null);
    const [autoNext, setAutoNext] = useState<number | null>(null);
    const [autoPaused, setAutoPaused] = useState(false);
    const [voiceEnabled, setVoiceEnabled] = useState(false);

    const phaseRef = useRef(phase);
    const questionRef = useRef<QuestionPayload | null>(null);
    const voiceRef = useRef(false);
    const timeoutSentRef = useRef<number>(-1);
    useEffect(() => { phaseRef.current = phase; }, [phase]);
    useEffect(() => { voiceRef.current = voiceEnabled; }, [voiceEnabled]);

    const speak = useCallback((text: string) => {
        if (typeof window === 'undefined' || !window.speechSynthesis) return;
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(text);
        utt.lang = 'uz-UZ'; utt.rate = 0.9;
        const voices = window.speechSynthesis.getVoices();
        const v = voices.find(x => x.lang.startsWith('uz')) || voices.find(x => x.lang.startsWith('ru')) || voices[0];
        if (v) utt.voice = v;
        window.speechSynthesis.speak(utt);
    }, []);

    const showQuestion = useCallback((q: QuestionPayload, answeredCount = 0, totalPlayers?: number) => {
        const same = questionRef.current?.questionIndex === q.questionIndex && phaseRef.current === 'question';
        questionRef.current = q;
        setQuestion(q);
        setQuestionEnd(null);
        setAutoNext(null);
        setPhase('question');
        phaseRef.current = 'question';
        setAnswered(a => ({ count: same ? Math.max(a.count, answeredCount) : answeredCount, total: totalPlayers ?? a.total }));
        if (!same && voiceRef.current) speak(q.text);
    }, [speak]);

    const showEnd = useCallback((payload: QuestionEndPayload) => {
        if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
        setQuestionEnd(payload);
        if (payload.teams) setTeams(payload.teams);
        setPhase('leaderboard');
        phaseRef.current = 'leaderboard';
        setAutoNext(payload.isLastQuestion ? null : AUTO_NEXT_SECONDS);
    }, []);

    const showGameEnd = useCallback((lb: LeaderboardEntry[], bs: Badge[]) => {
        if (phaseRef.current === 'badges') return;
        setFinalLeaderboard(lb); setBadges(bs || []); setPhase('badges');
        phaseRef.current = 'badges';
        setTimeout(fireConfetti, 300);
    }, []);

    useEffect(() => {
        const p = sessionStorage.getItem('gamePin');
        if (!p) { router.push('/teacher/create'); return; }
        setPin(p);
        syncServerClock();

        let starting = false;
        const resync = async () => {
            try {
                const res = await fetch(`/api/game/state?pin=${p}`, { cache: 'no-store' });
                if (res.status === 404) { router.push('/teacher/create'); return; }
                if (!res.ok) return;
                const data = await res.json();
                if (data.teamScores) setTeams(data.teamScores);
                if (data.status === 'lobby') {
                    if (!starting) { starting = true; await post('start', { pin: p }); starting = false; }
                    return;
                }
                if (data.status === 'ended') { showGameEnd(data.leaderboard ?? [], data.badges ?? []); return; }
                if (data.status === 'question' && data.currentQuestion) {
                    showQuestion(data.currentQuestion, data.answeredCount ?? 0, data.players?.length ?? 0);
                } else if (data.status === 'leaderboard' && data.questionEnd) {
                    questionRef.current = data.currentQuestion ?? questionRef.current;
                    if (data.currentQuestion) setQuestion(data.currentQuestion);
                    if (phaseRef.current !== 'leaderboard') showEnd(data.questionEnd);
                }
            } catch { /* tarmoq yo'q — keyingi urinishda */ }
        };

        const pusher = getPusherClient();
        const gameCh = pusher.subscribe(`game-${p}`);
        const hostCh = pusher.subscribe(`host-${p}`);
        gameCh.bind('pusher:subscription_succeeded', resync);
        pusher.connection.bind('connected', resync);
        gameCh.bind('question-start', (q: QuestionPayload) => showQuestion(q, 0));
        gameCh.bind('question-end', (payload: QuestionEndPayload) => showEnd(payload));
        gameCh.bind('game-end', ({ leaderboard, badges: bs }: { leaderboard: LeaderboardEntry[]; badges: Badge[] }) => showGameEnd(leaderboard, bs));
        gameCh.bind('blitz-answer-update', (d: { leaderboard: LeaderboardEntry[]; answeredCount: number; totalPlayers: number }) => {
            setBlitzLeaderboard(d.leaderboard);
            setAnswered({ count: d.answeredCount, total: d.totalPlayers });
        });
        gameCh.bind('team-assigned', (d: { teams: TeamData[] }) => setTeams(d.teams));
        gameCh.bind('team-update', (d: { teams: TeamData[]; combo?: { teamId: string; bonus: number } | null }) => {
            setTeams(d.teams);
            if (d.combo) { setTeamCombo(d.combo); setTimeout(() => setTeamCombo(null), 2500); }
        });
        hostCh.bind('player-answered', (d: { answeredCount?: number; totalPlayers?: number }) => {
            if (d.answeredCount !== undefined) setAnswered({ count: d.answeredCount, total: d.totalPlayers ?? 0 });
        });

        const onVisible = () => { if (document.visibilityState === 'visible') resync(); };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('online', resync);
        // Zaxira: Pusher xabari yo'qolsa ham ekran 4 soniyada tiklanadi
        const poll = setInterval(resync, 4000);
        resync();

        return () => {
            pusher.unsubscribe(`game-${p}`); pusher.unsubscribe(`host-${p}`);
            pusher.connection.unbind('connected', resync);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('online', resync);
            clearInterval(poll);
            if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
        };
    }, [router, showQuestion, showEnd, showGameEnd]);

    // Savol taymeri: server muddati bo'yicha; tugaganda serverdan yopishni so'raymiz (server o'zi tekshiradi)
    useEffect(() => {
        if (phase !== 'question' || !question) return;
        const deadline = question.deadline ?? ((question.questionStartTime ?? serverNow()) + question.timeLimit * 1000);
        const tick = () => {
            const left = Math.max(0, Math.ceil((deadline - serverNow()) / 1000));
            setTimeLeft(left);
            if (left === 0 && timeoutSentRef.current !== question.questionIndex) {
                timeoutSentRef.current = question.questionIndex;
                const ask = async () => {
                    const r = await post('end-question', { pin, questionIndex: question.questionIndex, onTimeout: true });
                    // Server hali muddat o'tmagan desa (soatlar farqi) — biroz kutib qayta so'raymiz
                    if (r?.early && phaseRef.current === 'question') setTimeout(ask, Math.min(3000, (r.retryInMs ?? 500) + 100));
                };
                ask();
            }
        };
        tick();
        const t = setInterval(tick, 250);
        return () => clearInterval(t);
    }, [phase, question, pin]);

    const handleNext = useCallback(async () => {
        const idx = questionRef.current?.questionIndex;
        setAutoNext(null);
        if (!pin) return;
        await post('next', { pin, fromIndex: idx });
    }, [pin]);

    // Avtomatik keyingi savol (to'xtatib qo'yish mumkin)
    useEffect(() => {
        if (autoNext === null || phase !== 'leaderboard' || autoPaused) return;
        if (autoNext <= 0) { handleNext(); return; }
        const t = setTimeout(() => setAutoNext(n => (n !== null ? n - 1 : null)), 1000);
        return () => clearTimeout(t);
    }, [autoNext, phase, autoPaused, handleNext]);

    const handlePlayAgain = async () => {
        if (!pin) return;
        await post('reset-for-continue', { pin });
        router.push(`/teacher/create?continuePin=${pin}`);
    };

    const pct = question ? (timeLeft / question.timeLimit) * 100 : 100;
    const tColor = !question ? '#0056b3' : timeLeft > question.timeLimit * 0.6 ? '#00E676' : timeLeft > question.timeLimit * 0.3 ? '#FFD600' : '#FF1744';

    if (phase === 'loading') return (
        <div className="bg-host min-h-screen flex items-center justify-center">
            <div className="text-center glass p-14 rounded-3xl">
                <div className="text-7xl mb-5 animate-spin-slow">⚡</div>
                <p className="text-white/50 font-bold text-2xl">O&apos;yin boshlanmoqda...</p>
            </div>
        </div>
    );

    /* ── Blitz (eski) — poyga paneli ── */
    if (phase === 'question' && question?.type === 'blitz') return (
        <BlitzRaceBar
            leaderboard={blitzLeaderboard}
            answeredCount={answered.count}
            totalPlayers={answered.total}
            questionIndex={question.questionIndex}
            total={question.total}
            timeLeft={timeLeft}
            timeLimit={question.timeLimit}
            questionText={question.text}
            pin={pin}
            onSkip={() => post('blitz-next', { pin, fromIndex: question.questionIndex })}
        />
    );

    /* ── Savol ── */
    if (phase === 'question' && question) return (
        <div className="bg-host min-h-screen flex flex-col">
            <div className="flex items-center justify-between px-8 py-4 border-b border-white/10">
                <div className="flex items-center gap-3">
                    <span className="text-white font-black text-lg">Zukk<span className="logo-z">oo</span></span>
                    <div className="glass-blue px-4 py-1.5 rounded-xl">
                        <span className="text-white/50 font-bold text-sm">Savol </span>
                        <span className="text-white font-extrabold">{question.questionIndex + 1}</span>
                        <span className="text-white/40 font-bold"> / {question.total}</span>
                    </div>
                    <div className="glass px-4 py-1.5 rounded-xl">
                        <span className="text-white/50 font-bold text-sm">Javob: </span>
                        <span className="text-white font-extrabold">{answered.count}</span>
                        {answered.total > 0 && <span className="text-white/40 font-bold"> / {answered.total}</span>}
                    </div>
                </div>
                <div className="relative">
                    <svg width="90" height="90" className="-rotate-90">
                        <circle cx="45" cy="45" r="38" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="7" />
                        <circle cx="45" cy="45" r="38" fill="none" stroke={tColor} strokeWidth="7" strokeLinecap="round"
                            strokeDasharray={`${2 * Math.PI * 38}`}
                            strokeDashoffset={`${2 * Math.PI * 38 * (1 - pct / 100)}`}
                            className="timer-ring" style={{ filter: `drop-shadow(0 0 10px ${tColor})` }} />
                    </svg>
                    <span className="absolute inset-0 flex items-center justify-center text-2xl font-black" style={{ color: tColor }}>{timeLeft}</span>
                </div>
                <div className="flex items-center gap-3">
                    <button onClick={() => {
                        const next = !voiceEnabled;
                        setVoiceEnabled(next);
                        if (next) speak(question.text); else window.speechSynthesis?.cancel();
                    }}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold text-sm transition-all hover:scale-105"
                        style={{
                            background: voiceEnabled ? 'rgba(0,230,118,0.15)' : 'rgba(255,255,255,0.07)',
                            border: `1px solid ${voiceEnabled ? 'rgba(0,230,118,0.4)' : 'rgba(255,255,255,0.15)'}`,
                            color: voiceEnabled ? '#00E676' : 'rgba(255,255,255,0.4)',
                        }}>
                        {voiceEnabled ? '🎙️' : '🔇'} AI Ovoz
                    </button>
                    <button onClick={() => post('end-question', { pin, questionIndex: question.questionIndex })}
                        className="px-3 py-2 rounded-xl font-bold text-sm text-white/60 hover:text-white transition-colors"
                        style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.15)' }}>
                        ⏭ Yakunlash
                    </button>
                    <div className="glass px-5 py-2 rounded-xl">
                        <span className="text-white/50 text-sm font-bold">PIN: </span>
                        <span className="text-yellow-400 font-black text-xl tracking-widest">{pin}</span>
                    </div>
                </div>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center gap-8 px-8 md:px-16 py-8">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {question.imageUrl && <img src={question.imageUrl} alt="" className="max-h-52 rounded-3xl object-cover shadow-2xl" />}
                <h2 className="text-3xl md:text-5xl font-black text-white text-center leading-tight max-w-5xl"
                    style={{ textShadow: '0 2px 24px rgba(0,0,0,0.6)' }}>{question.text}</h2>
                <HostQuestionView q={question} />
            </div>
            <div className="h-2 bg-white/10">
                <div className="h-full transition-all duration-300" style={{ width: `${pct}%`, background: tColor, boxShadow: `0 0 14px ${tColor}` }} />
            </div>

            {teams.length > 0 && (
                <div className="fixed right-4 top-24 w-72 z-30">
                    <TeamRaceTrack
                        teams={teams}
                        maxScore={Math.max(...teams.map(t => t.score), 1) * 1.5}
                        combo={teamCombo}
                        isPro={isPro}
                        phase="question"
                        onShield={teamId => post('team-shield', { pin, teamId })}
                    />
                </div>
            )}
        </div>
    );

    /* ── Savol yakuni: to'g'ri javob + statistika + reyting ── */
    if (phase === 'leaderboard' && questionEnd) return (
        <div className="bg-host min-h-screen flex flex-col items-center justify-center gap-6 p-8">
            {question && <p className="text-white/60 font-bold text-xl text-center max-w-4xl">{question.text}</p>}
            <HostRevealView end={questionEnd} />

            {teams.length > 0 && (
                <div className="w-full max-w-2xl flex flex-wrap justify-center gap-3">
                    {[...teams].sort((a, b) => b.score - a.score).map((t, i) => (
                        <div key={t.id} className="glass px-4 py-2 rounded-xl flex items-center gap-2" style={{ border: `1px solid ${t.color}66` }}>
                            <span>{RANK_ICONS[i]}</span><span>{t.emoji}</span>
                            <span className="text-white font-bold">{t.name}</span>
                            <span className="font-black" style={{ color: t.color }}>{t.score.toLocaleString()}</span>
                        </div>
                    ))}
                </div>
            )}

            <h2 className="text-3xl font-black text-white">🏆 Reyting</h2>
            <div className="w-full max-w-2xl space-y-3">
                {questionEnd.leaderboard.map((e, i) => (
                    <motion.div key={e.nickname} initial={{ x: -40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: i * 0.06 }}
                        className="flex items-center gap-5 p-4 rounded-2xl"
                        style={{ background: 'rgba(0,86,179,0.12)', border: `1px solid ${RANK_COLORS[i]}44` }}>
                        <span className="text-3xl">{RANK_ICONS[i]}</span>
                        <span className="text-3xl">{e.avatar}</span>
                        <span className="flex-1 text-white font-extrabold text-xl">{e.nickname}</span>
                        {e.streak >= 3 && <span className="text-orange-400 font-black">🔥{e.streak}</span>}
                        <span className="font-black text-2xl" style={{ color: RANK_COLORS[i] }}>{e.score.toLocaleString()}</span>
                    </motion.div>
                ))}
            </div>
            <div className="flex items-center gap-3">
                <button onClick={handleNext} className="btn-primary text-xl px-10 py-5 flex items-center justify-center gap-2 transition-all">
                    {questionEnd.isLastQuestion ? '🏁 Yakunlash' : `➡️ Keyingi savol${autoNext !== null && !autoPaused ? ` (${autoNext}s)` : ''}`}
                </button>
                {autoNext !== null && (
                    <button onClick={() => setAutoPaused(v => !v)} className="px-4 py-5 rounded-2xl font-bold text-white/60 hover:text-white"
                        style={{ background: 'rgba(255,255,255,0.07)' }}>
                        {autoPaused ? '▶️ Davom' : '⏸ Toʻxtatish'}
                    </button>
                )}
            </div>
            {question && (question.type ?? 'multiple') === 'multiple' && (
                <ReportQuestionButton key={question.questionIndex} questionText={question.text} />
            )}
        </div>
    );

    /* ── O'yin yakuni ── */
    if (phase === 'badges') return (
        <div className="bg-host min-h-screen flex flex-col items-center justify-center p-8 text-center">
            <motion.div initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="text-8xl mb-4">🏆</motion.div>
            <h1 className="text-5xl font-black text-white mb-1">O&apos;yin Tugadi!</h1>
            <p className="text-white/40 mb-8 font-bold">Mukofotlar marosimi</p>

            {badges.length > 0 && (
                <div className="flex flex-wrap justify-center gap-4 mb-8 w-full max-w-3xl">
                    {badges.map((b, i) => (
                        <motion.div key={i} initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: i * 0.3 }}
                            className="glass p-5 rounded-2xl text-center flex-1 min-w-48"
                            style={{ border: '1px solid rgba(255,214,0,0.3)' }}>
                            <div className="text-5xl mb-2">{b.icon}</div>
                            <p className="text-yellow-400 font-black text-lg">{b.badge}</p>
                            <p className="text-white font-extrabold text-base mt-1">{b.avatar} {b.nickname}</p>
                            <p className="text-white/40 text-xs mt-0.5">{b.desc}</p>
                        </motion.div>
                    ))}
                </div>
            )}

            <div className="w-full max-w-xl space-y-3 mb-8">
                {finalLeaderboard.slice(0, 5).map((e, i) => (
                    <motion.div key={i} initial={{ x: -40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: badges.length * 0.3 + i * 0.12 }}
                        className="flex items-center gap-4 p-4 rounded-2xl"
                        style={{ background: 'rgba(0,86,179,0.15)', border: `2px solid ${RANK_COLORS[i]}55` }}>
                        <span className="text-4xl">{RANK_ICONS[i]}</span>
                        <span className="text-3xl">{e.avatar}</span>
                        <span className="flex-1 text-white font-black text-xl text-left">{e.nickname}</span>
                        <span className="font-black text-2xl" style={{ color: RANK_COLORS[i] }}>{e.score.toLocaleString()}</span>
                    </motion.div>
                ))}
            </div>

            <div className="flex flex-col md:flex-row items-center gap-4 w-full max-w-xl">
                <button onClick={() => router.push('/')} className="btn-primary flex-1 text-lg px-8 py-4 bg-gray-600 hover:bg-gray-500 text-white shadow-none">🏠 Bosh sahifaga</button>
                <button onClick={handlePlayAgain} className="btn-primary flex-1 text-lg px-8 py-4 bg-blue-600 hover:bg-blue-500 shadow-[0_0_20px_rgba(37,99,235,0.4)]">
                    🔄 Yana o&apos;ynash <br /><span className="text-xs opacity-70">(Shu o&apos;yinchilar bilan)</span>
                </button>
            </div>
        </div>
    );

    return null;
}
