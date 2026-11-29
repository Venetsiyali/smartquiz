'use client';

import { motion } from 'framer-motion';

/** O'qituvchi (proyektor) ekranida savol davomida ko'rinadigan qism — HECH QACHON to'g'ri javobsiz. */
export interface HostQuestion {
    questionIndex: number; total: number; text: string; type?: string;
    options?: string[]; optionImages?: (string | null)[] | null;
    pairs?: { term: string; definition: string }[] | null;
    anagramWordLength?: number | null;
    timeLimit: number; imageUrl?: string;
}

const OPTION_COLORS = [
    { icon: '🔴', label: 'A' }, { icon: '🔵', label: 'B' }, { icon: '🟡', label: 'C' }, { icon: '🟢', label: 'D' },
];

const Waiting = ({ children }: { children: React.ReactNode }) => (
    <motion.p animate={{ opacity: [0.4, 0.9, 0.4] }} transition={{ repeat: Infinity, duration: 1.5 }}
        className="text-center text-white/50 font-bold text-xl">{children}</motion.p>
);

export default function HostQuestionView({ q }: { q: HostQuestion }) {
    const type = q.type || 'multiple';
    const options = q.options ?? [];

    if (type === 'multiple' || type === 'truefalse') {
        return (
            <div className={`grid gap-5 w-full max-w-5xl ${options.length === 2 ? 'grid-cols-2' : 'grid-cols-2'}`}>
                {options.map((opt, i) => (
                    <div key={i} className="btn-answer text-xl md:text-2xl justify-start">
                        <span className="text-3xl">{OPTION_COLORS[i]?.icon}</span>
                        <span className="font-extrabold mr-2">{OPTION_COLORS[i]?.label}.</span>
                        <span>{opt}</span>
                    </div>
                ))}
            </div>
        );
    }

    if (type === 'order') {
        // Bloklar o'quvchilarga qanday aralash ko'rsatilgan bo'lsa, shunday
        return (
            <div className="w-full max-w-3xl space-y-3">
                <div className="flex flex-wrap justify-center gap-3">
                    {options.map((opt, i) => (
                        <div key={i} className="glass px-5 py-3 rounded-2xl text-white font-bold text-lg">{opt}</div>
                    ))}
                </div>
                <Waiting>⏳ Oʻquvchilar zanjirni tuzmoqda...</Waiting>
            </div>
        );
    }

    if (type === 'match') {
        // Faqat atamalar — taʼriflar ekranda koʻrsatilmaydi (aks holda javob ochilib qoladi)
        return (
            <div className="w-full max-w-3xl space-y-4">
                <div className="flex flex-wrap justify-center gap-3">
                    {(q.pairs ?? []).map((p, i) => (
                        <div key={i} className="glass px-5 py-3 rounded-2xl text-blue-200 font-black text-lg">💎 {p.term}</div>
                    ))}
                </div>
                <Waiting>⏳ Oʻquvchilar juftlarni ulamoqda...</Waiting>
            </div>
        );
    }

    if (type === 'anagram') {
        return (
            <div className="space-y-5">
                <div className="flex justify-center gap-2">
                    {Array.from({ length: q.anagramWordLength ?? 0 }).map((_, i) => (
                        <div key={i} className="w-12 h-14 rounded-xl border-2 border-dashed border-white/25" />
                    ))}
                </div>
                <Waiting>🔐 Oʻquvchilar soʻzni tiklamoqda...</Waiting>
            </div>
        );
    }

    return <Waiting>⏳ Oʻquvchilar javob bermoqda...</Waiting>;
}
