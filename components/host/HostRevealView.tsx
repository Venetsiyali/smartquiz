'use client';

import { motion } from 'framer-motion';

/** Savol yopilgandan keyin proyektorda: to'g'ri javob + sinf statistikasi. */
export interface QuestionEndData {
    questionIndex?: number;
    questionType?: string;
    reveal?: Record<string, any>;
    correctOptions?: number[];
    explanation?: string | null;
    options?: string[];
    stats?: { answered: number; total: number; correct: number; avgFraction: number; counts: Record<string, number> };
    isLastQuestion: boolean;
}

const OPTION_ICONS = ['🔴', '🔵', '🟡', '🟢'];

export default function HostRevealView({ end }: { end: QuestionEndData }) {
    const r = end.reveal ?? { correctOptions: end.correctOptions, explanation: end.explanation, options: end.options };
    const type = end.questionType || 'multiple';
    const s = end.stats;
    const options: string[] = r.options ?? [];
    const correct: number[] = r.correctOptions ?? [];

    return (
        <div className="w-full max-w-3xl space-y-4">
            {s && (
                <div className="flex justify-center gap-3 text-center">
                    <div className="glass px-5 py-3 rounded-2xl">
                        <p className="text-white/40 text-xs font-black tracking-widest">JAVOB BERDI</p>
                        <p className="text-white text-2xl font-black">{s.answered}/{s.total}</p>
                    </div>
                    <div className="glass px-5 py-3 rounded-2xl">
                        <p className="text-white/40 text-xs font-black tracking-widest">TOʻGʻRI</p>
                        <p className="text-green-400 text-2xl font-black">{s.correct}</p>
                    </div>
                    {type !== 'multiple' && type !== 'truefalse' && (
                        <div className="glass px-5 py-3 rounded-2xl">
                            <p className="text-white/40 text-xs font-black tracking-widest">OʻRTACHA ANIQLIK</p>
                            <p className="text-yellow-400 text-2xl font-black">{Math.round((s.avgFraction || 0) * 100)}%</p>
                        </div>
                    )}
                </div>
            )}

            {(type === 'multiple' || type === 'truefalse') && options.length > 0 && (
                <div className="space-y-2">
                    {options.map((opt, i) => {
                        const isRight = correct.includes(i);
                        const count = s?.counts?.[String(i)] ?? 0;
                        const pct = s && s.answered > 0 ? (count / s.answered) * 100 : 0;
                        return (
                            <div key={i} className="relative overflow-hidden rounded-2xl px-5 py-3 flex items-center gap-3"
                                style={{ background: 'rgba(255,255,255,0.05)', border: `2px solid ${isRight ? '#00E676' : 'rgba(255,255,255,0.08)'}` }}>
                                <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8 }}
                                    className="absolute inset-y-0 left-0" style={{ background: isRight ? 'rgba(0,230,118,0.18)' : 'rgba(255,255,255,0.06)' }} />
                                <span className="relative text-2xl">{OPTION_ICONS[i]}</span>
                                <span className={`relative flex-1 font-bold text-lg ${isRight ? 'text-green-300' : 'text-white/60'}`}>{opt}</span>
                                <span className="relative font-black text-white/70">{count}</span>
                                {isRight && <span className="relative text-green-400 text-xl">✓</span>}
                            </div>
                        );
                    })}
                </div>
            )}

            {type === 'order' && s && s.answered > 0 && (
                <div className="flex rounded-full overflow-hidden h-7 text-xs font-black text-black/80">
                    {([['full', '#00E676', 'Toʻliq'], ['partial', '#FFD600', 'Qisman'], ['zero', '#FF5470', 'Xato']] as const).map(([k, c, label]) => {
                        const n = s.counts?.[k] ?? 0;
                        if (!n) return null;
                        return (
                            <div key={k} className="flex items-center justify-center whitespace-nowrap px-2"
                                style={{ width: `${(n / s.answered) * 100}%`, background: c }}>{label}: {n}</div>
                        );
                    })}
                </div>
            )}

            {type === 'order' && options.length > 0 && (
                <div className="space-y-2">
                    {(correct.length ? correct : options.map((_, i) => i)).map((oi, pos) => (
                        <div key={pos} className="glass px-5 py-3 rounded-2xl flex items-center gap-3">
                            <span className="w-8 h-8 rounded-lg flex items-center justify-center font-black text-green-300" style={{ background: 'rgba(0,230,118,0.15)' }}>{pos + 1}</span>
                            <span className="text-white font-bold text-lg">{options[oi]}</span>
                        </div>
                    ))}
                </div>
            )}

            {type === 'anagram' && options[0] && (
                <p className="text-center text-5xl font-black tracking-[0.3em] text-indigo-300">{options[0]}</p>
            )}

            {r.explanation && (
                <div className="glass-blue px-6 py-4 rounded-2xl border border-blue-500/30">
                    <p className="text-blue-300 font-bold text-xs tracking-widest mb-1">💡 BILASIZMI?</p>
                    <p className="text-white font-semibold text-base">{r.explanation}</p>
                </div>
            )}
        </div>
    );
}
