'use client';

import { useState, useRef, useCallback, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { v4 as uuidv4 } from 'uuid';
import { useSubscription, ProLock, CrownBadge, PLAN_LIMITS } from '@/lib/subscriptionContext';
import RateLimitModal from '@/components/ai/RateLimitModal';
import { SHOW_AUTHOR_PAGE } from '@/lib/featureFlags';
import BankPicker, { type BankPickerLabels, type PickedQuestion } from '@/components/bank/BankPicker';
import ExternalImport, { type ExternalImportLabels, type ExternalQuestion } from '@/components/bank/ExternalImport';

type QuestionType = 'multiple' | 'truefalse' | 'order' | 'match' | 'blitz' | 'anagram';

interface AnswerOption { text: string; isCorrect: boolean; }
interface OrderItem { text: string; imageUrl?: string; }
interface MatchPair { term: string; definition: string; termImage?: string; definitionImage?: string; }
interface QuizQuestion {
    id: string; type: QuestionType; text: string;
    options: AnswerOption[]; orderItems?: OrderItem[]; matchPairs?: MatchPair[];
    timeLimit: number;
    imageUrl?: string; explanation?: string;
    anagramWord?: string; // the word to guess (stored separate from clue)
}


const MULTI_DEFAULTS = (): AnswerOption[] => [
    { text: '', isCorrect: false }, { text: '', isCorrect: false },
    { text: '', isCorrect: false }, { text: '', isCorrect: false },
];
const TF_DEFAULTS = (): AnswerOption[] => [
    { text: "To'g'ri ✅", isCorrect: false },
    { text: "Noto'g'ri ❌", isCorrect: false },
];
const ORDER_DEFAULTS = (): OrderItem[] => [
    { text: '' }, { text: '' }, { text: '' }, { text: '' },
];
const MATCH_DEFAULTS = (): MatchPair[] => [
    { term: '', definition: '' }, { term: '', definition: '' },
    { term: '', definition: '' }, { term: '', definition: '' },
];
const TIME_OPTIONS = [10, 20, 30, 60, 90, 120];
const BLITZ_TIME_OPTIONS = [3, 4, 5]; // Blitz only — ultra short
const BLITZ_DEFAULTS = (): AnswerOption[] => [
    { text: "TO'G'RI", isCorrect: false },
    { text: "NOTO'G'RI", isCorrect: false },
];

const OPTION_COLORS = [
    { cls: 'btn-red', icon: '🔴' }, { cls: 'btn-blue', icon: '🔵' },
    { cls: 'btn-yellow', icon: '🟡' }, { cls: 'btn-green', icon: '🟢' },
];

/* ── File Upload Modal ── */
function FileModal({ onClose, onImport }: { onClose: () => void; onImport: (qs: QuizQuestion[]) => void }) {
    const t = useTranslations('TeacherCreate.Modals');
    const { isPro } = useSubscription();
    const [file, setFile] = useState<File | null>(null);
    const [count, setCount] = useState(5);
    const locale = useLocale();
    const [lang, setLang] = useState(locale);
    const [provider, setProvider] = useState<'groq'|'gemini'>('groq');
    const [timeLimit, setTimeLimit] = useState(20);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [errorFunny, setErrorFunny] = useState(false);
    const [preview, setPreview] = useState<QuizQuestion[] | null>(null);
    const [fileInfo, setFileInfo] = useState<{ name: string; chars: number } | null>(null);
    const [rateLimit, setRateLimit] = useState<{ retryAfter: number | null } | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const handleUpload = async () => {
        if (!file) { setError(t('selectFile')); return; }
        setError(''); setErrorFunny(false); setLoading(true); setPreview(null);

        const fd = new FormData();
        fd.append('file', file);
        fd.append('count', String(count));
        fd.append('language', lang);
        fd.append('timeLimit', String(timeLimit));
        fd.append('provider', provider);

        try {
            const res = await fetch('/api/ai/upload', { method: 'POST', body: fd });
            const data = await res.json();
            if (res.status === 429 && data.rateLimited) {
                setRateLimit({ retryAfter: data.retryAfter ?? null });
                setLoading(false);
                return;
            }
            if (!res.ok) { setErrorFunny(!!data.funny); setError(data.error || t('error')); setLoading(false); return; }

            const mapped: QuizQuestion[] = data.questions.map((q: any) => ({
                id: uuidv4(), type: 'multiple' as QuestionType, text: q.text,
                options: q.options.map((o: string, i: number) => ({ text: o, isCorrect: q.correctOptions.includes(i) })),
                timeLimit: q.timeLimit || timeLimit,
                explanation: q.explanation || '',
            }));
            setPreview(mapped);
            setFileInfo(data.fileInfo);
        } catch { setError(t('serverError')); }
        setLoading(false);
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(10px)' }}>
            {rateLimit && <RateLimitModal retryAfter={rateLimit.retryAfter} onClose={() => { setRateLimit(null); onClose(); }} />}
            <div className="glass w-full max-w-2xl rounded-3xl p-6 space-y-5 max-h-[90vh] overflow-y-auto scrollbar-hide">
                <div className="flex items-center justify-between">
                    <div>
                        <h2 className="text-xl font-black text-white">{t('fileTitle')}</h2>
                        <p className="text-white/40 text-xs font-bold">{t('fileSubtitle')}</p>
                    </div>
                    <button onClick={onClose} className="text-white/40 hover:text-white text-3xl">×</button>
                </div>

                <div className="flex bg-black/40 rounded-xl p-1">
                    <button onClick={() => setProvider('groq')}
                        className={`flex-1 py-2 text-xs sm:text-sm rounded-lg font-bold transition-all ${provider === 'groq' ? 'bg-[#0056b3] text-white shadow-lg' : 'text-white/40 hover:text-white hover:bg-white/5'}`}>
                        {t('aiOson')}
                    </button>
                    <button onClick={() => setProvider('gemini')}
                        className={`flex-1 py-2 text-xs sm:text-sm rounded-lg font-bold transition-all ${provider === 'gemini' ? 'bg-[#d81b60] text-white shadow-lg' : 'text-white/40 hover:text-white hover:bg-white/5'}`}>
                        {t('aiQiyin')}
                    </button>
                </div>

                {/* Drop zone */}
                <div onClick={() => inputRef.current?.click()}
                    className="border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all hover:border-[#0056b3]"
                    style={{ borderColor: file ? '#00E676' : 'rgba(255,255,255,0.2)' }}>
                    <input ref={inputRef} type="file" accept=".pdf,.docx" className="hidden"
                        onChange={e => { setFile(e.target.files?.[0] || null); setPreview(null); }} />
                    <div className="text-4xl mb-2">{file ? '📄' : '📁'}</div>
                    {file ? (
                        <div>
                            <p className="text-green-400 font-bold">{file.name}</p>
                            <p className="text-white/40 text-xs">{(file.size / 1024).toFixed(1)} KB</p>
                        </div>
                    ) : (
                        <div>
                            <p className="text-white/60 font-bold">{t('dropzoneText')}</p>
                            <p className="text-white/30 text-sm">{t('orClick')}</p>
                        </div>
                    )}
                </div>

                <div className="grid grid-cols-3 gap-3">
                    <div>
                        <label className="text-white/50 font-bold text-xs block mb-1.5">{t('count')}</label>
                        <div className="flex flex-wrap gap-1.5">
                            {[3, 5, 8, 10, 15, 20, 30].map(n => {
                                const locked = (n > 10) && !isPro;
                                return (
                                    <button key={n} onClick={() => !locked && setCount(n)}
                                        className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all ${locked ? 'opacity-50 cursor-not-allowed' : ''}`}
                                        style={count === n ? { background: '#0056b3', color: 'white' } : { background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.5)' }}>
                                        {n} {locked && <ProLock />}
                                    </button>
                                )
                            })}
                        </div>
                    </div>
                    <div>
                        <label className="text-white/50 font-bold text-xs block mb-1.5">{t('lang')}</label>
                        <div className="flex gap-1.5">
                            {[{ c: 'uz', l: '🇺🇿' }, { c: 'ru', l: '🇷🇺' }, { c: 'en', l: '🇬🇧' }].map(x => (
                                <button key={x.c} onClick={() => setLang(x.c)}
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all"
                                    style={lang === x.c ? { background: '#0056b3', color: 'white' } : { background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.5)' }}>
                                    {x.l}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div>
                        <label className="text-white/50 font-bold text-xs block mb-1.5">{t('time')}</label>
                        <div className="flex flex-wrap gap-1">
                            {[20, 30, 60].map(t => (
                                <button key={t} onClick={() => setTimeLimit(t)}
                                    className="px-2 py-1.5 rounded-lg text-xs font-bold transition-all"
                                    style={timeLimit === t ? { background: '#FF1744', color: 'white' } : { background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.5)' }}>
                                    {t}s
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {error && <p className={`font-bold text-sm text-center rounded-xl py-2 px-3 ${errorFunny ? 'text-amber-400 bg-amber-500/10' : 'text-red-400 bg-red-500/10'}`}>{errorFunny ? error : `⚠️ ${error}`}</p>}

                <button onClick={handleUpload} disabled={loading || !file}
                    className="w-full btn-primary justify-center disabled:opacity-50 disabled:transform-none">
                    {loading ? <><span className="animate-spin">⚙️</span> {t('analyzing')}</> : t('analyzeBtn')}
                </button>

                {fileInfo && <p className="text-center text-white/30 text-xs">{fileInfo.name} · {fileInfo.chars.toLocaleString()} {t('charsRead')}</p>}

                {preview && (
                    <div className="space-y-3">
                        <p className="text-green-400 font-bold text-sm">✅ {t('qsReady', { count: preview.length })}</p>
                        <div className="space-y-2 max-h-52 overflow-y-auto scrollbar-hide">
                            {preview.map((q, i) => (
                                <div key={q.id} className="glass-blue p-3 rounded-xl">
                                    <p className="text-white font-bold text-sm mb-1">{i + 1}. {q.text}</p>
                                    {q.explanation && <p className="text-white/40 text-xs mb-2">💡 {q.explanation}</p>}
                                    <div className="grid grid-cols-2 gap-1">
                                        {q.options.map((o, oi) => (
                                            <div key={oi} className={`text-xs px-2 py-1 rounded-lg font-semibold ${o.isCorrect ? 'bg-green-500/20 text-green-300' : 'bg-white/5 text-white/40'}`}>
                                                {['🔴', '🔵', '🟡', '🟢'][oi]} {o.text.slice(0, 30)}{o.text.length > 30 ? '…' : ''}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                        <button onClick={() => { onImport(preview); onClose(); }}
                            className="w-full py-4 rounded-2xl font-extrabold text-white text-lg hover:scale-105 transition-all"
                            style={{ background: 'linear-gradient(135deg, #00E676, #009944)', boxShadow: '0 8px 28px rgba(0,230,118,0.35)' }}>
                            {t('addBtn')}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

/* ── AI Text Modal ── */
function AIModal({ onClose, onImport, gameType = 'multiple' }: { onClose: () => void; onImport: (qs: QuizQuestion[]) => void; gameType?: string }) {
    const t = useTranslations('TeacherCreate.Modals');
    const { isPro } = useSubscription();
    const [topic, setTopic] = useState('');
    const [count, setCount] = useState(5);
    const locale = useLocale();
    const [lang, setLang] = useState(locale);
    const [provider, setProvider] = useState<'groq'|'gemini'>('groq');
    const [timeLimit, setTimeLimit] = useState(gameType === 'blitz' ? 5 : gameType === 'anagram' ? 30 : 20);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [errorFunny, setErrorFunny] = useState(false);
    const [preview, setPreview] = useState<QuizQuestion[] | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [rateLimit, setRateLimit] = useState<{ retryAfter: number | null } | null>(null);

    // O'yin turi bo'yicha label
    const gameLabel: Record<string, string> = {
        multiple: 'Zukkoo (Classic)', truefalse: 'Bliz-Sohat', order: 'Mantiqiy Zanjir',
        match: 'Terminlar Jangi', anagram: 'Yashirin Kod', blitz: 'Blitz', team: 'Jamoaviy',
    };

    // AI javobini o'yin turiga qarab platformaning ichki formatiga moslashtiruvchi funksiya
    const mapAIResponse = (questions: any[]): QuizQuestion[] => {
        return questions.map((q: any) => {
            const base = { id: uuidv4(), timeLimit, explanation: q.explanation || '' };

            if (gameType === 'truefalse') {
                return {
                    ...base, type: 'truefalse' as QuestionType,
                    text: q.text || '',
                    options: [
                        { text: "To'g'ri ✅", isCorrect: q.correctOptions?.[0] === 0 },
                        { text: "Noto'g'ri ❌", isCorrect: q.correctOptions?.[0] === 1 },
                    ],
                };
            }
            if (gameType === 'order') {
                // q.options massivida to'g'ri tartib berilgan
                const items: OrderItem[] = (q.options || []).map((text: string) => ({ text }));
                return {
                    ...base, type: 'order' as QuestionType,
                    text: q.text || 'Tartibga soling:',
                    options: [],
                    orderItems: items,
                };
            }
            if (gameType === 'match') {
                const pairs: MatchPair[] = (q.pairs || []).map((p: any) => ({
                    term: p.term || '', definition: p.definition || '',
                }));
                return {
                    ...base, type: 'match' as QuestionType,
                    text: q.text || 'Moslang:',
                    options: [],
                    matchPairs: pairs,
                };
            }
            if (gameType === 'anagram') {
                // q.options[0] → yashirin so'z, q.text → ishora (hint)
                const word = (q.options?.[0] || '').toUpperCase().trim();
                return {
                    ...base, type: 'anagram' as QuestionType,
                    text: q.text || '',  // ishora (hint) matn
                    anagramWord: word,
                    options: [],
                };
            }
            if (gameType === 'blitz') {
                return {
                    ...base, type: 'blitz' as QuestionType,
                    text: q.text || '',
                    options: [
                        { text: "TO'G'RI", isCorrect: q.correctOptions?.[0] === 0 },
                        { text: "NOTO'G'RI", isCorrect: q.correctOptions?.[0] === 1 },
                    ],
                };
            }
            // default: classic, multiple, team → all map to 'multiple' QuestionType
            return {
                ...base, type: (gameType === 'team' || gameType === 'classic' ? 'multiple' : gameType) as QuestionType,
                text: q.text || '',
                options: (q.options || []).map((o: string, i: number) => ({
                    text: o, isCorrect: (q.correctOptions || []).includes(i),
                })),
            };
        });
    };

    const generate = async () => {
        if (!topic.trim()) { setError(t('topicRequired')); return; }
        setError(''); setErrorFunny(false); setLoading(true); setPreview(null); setNotice(null);
        try {
            const res = await fetch('/api/ai/generate', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                // gameType va timeLimit ham yuboriladi
                body: JSON.stringify({ topic, count, language: lang, gameType, timeLimit, provider }),
            });
            const data = await res.json();
            if (res.status === 429 && data.rateLimited) {
                setRateLimit({ retryAfter: data.retryAfter ?? null });
                setLoading(false);
                return;
            }
            if (!res.ok) { setErrorFunny(!!data.funny); setError(data.error || 'Xatolik'); setLoading(false); return; }
            const mapped = mapAIResponse(data.questions || []);
            if (mapped.length === 0) { setError("AI savollarni to'g'ri formatlamadi"); setLoading(false); return; }
            setNotice(data.notice ?? null);
            setPreview(mapped);
        } catch { setError(t('serverError')); }
        setLoading(false);
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(10px)' }}>
            {rateLimit && <RateLimitModal retryAfter={rateLimit.retryAfter} onClose={() => { setRateLimit(null); onClose(); }} />}
            <div className="glass w-full max-w-xl rounded-3xl p-6 space-y-4 max-h-[90vh] overflow-y-auto scrollbar-hide">
                <div className="flex items-center justify-between">
                    <div>
                        <h2 className="text-xl font-black text-white">{t('aiTitle')}</h2>
                        <div className="flex items-center gap-2 mt-1">
                            <p className="text-white/40 text-xs">{t('aiSubtitle')}</p>
                            {/* Joriy o'yin turi ko'rsatiladi */}
                            <span className="px-2 py-0.5 rounded-lg text-xs font-bold" style={{ background: 'rgba(0,86,179,0.3)', color: '#60a5fa' }}>
                                🎮 {gameLabel[gameType] || gameType}
                            </span>
                        </div>
                    </div>
                    <button onClick={onClose} className="text-white/40 hover:text-white text-3xl">×</button>
                </div>
                
                <div className="flex bg-black/40 rounded-xl p-1">
                    <button onClick={() => setProvider('groq')}
                        className={`flex-1 py-2 text-xs sm:text-sm rounded-lg font-bold transition-all ${provider === 'groq' ? 'bg-[#0056b3] text-white shadow-lg' : 'text-white/40 hover:text-white hover:bg-white/5'}`}>
                        {t('aiOson')}
                    </button>
                    <button onClick={() => setProvider('gemini')}
                        className={`flex-1 py-2 text-xs sm:text-sm rounded-lg font-bold transition-all ${provider === 'gemini' ? 'bg-[#d81b60] text-white shadow-lg' : 'text-white/40 hover:text-white hover:bg-white/5'}`}>
                        {t('aiQiyin')}
                    </button>
                </div>

                <input value={topic} onChange={e => setTopic(e.target.value)}
                    placeholder={t('aiTopicPlaceholder')}
                    className="input-game" onKeyDown={e => e.key === 'Enter' && generate()} />
                <div className="flex gap-3 flex-wrap">
                    {[3, 5, 8, 10, 20, 30].map(n => {
                        const locked = (n > 10) && !isPro;
                        return (
                            <button key={n} onClick={() => !locked && setCount(n)} className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-bold transition-all ${locked ? 'opacity-50 cursor-not-allowed' : ''}`}
                                style={count === n ? { background: '#0056b3', color: 'white' } : { background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.5)' }}>
                                {n} {locked && <ProLock />}
                            </button>
                        )
                    })}
                    {[{ c: 'uz', l: '🇺🇿 UZ' }, { c: 'ru', l: '🇷🇺 RU' }, { c: 'en', l: '🇬🇧 EN' }].map(x => (
                        <button key={x.c} onClick={() => setLang(x.c)} className="px-3 py-1.5 rounded-lg text-sm font-bold transition-all"
                            style={lang === x.c ? { background: '#0056b3', color: 'white' } : { background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.5)' }}>{x.l}</button>
                    ))}
                    {/* Blitz uchun 3-5s, anagram uchun 30-90s, qolganlar uchun 20-60s */}
                    {(gameType === 'blitz' ? [3, 4, 5] : gameType === 'anagram' ? [30, 60, 90] : [20, 30, 60]).map(s => (
                        <button key={s} onClick={() => setTimeLimit(s)} className="px-3 py-1.5 rounded-lg text-sm font-bold transition-all"
                            style={timeLimit === s ? { background: '#FF1744', color: 'white' } : { background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.5)' }}>{s}s</button>
                    ))}
                </div>
                {error && <p className={`text-sm font-bold rounded-xl py-2 text-center px-3 ${errorFunny ? 'text-amber-400 bg-amber-500/10' : 'text-red-400 bg-red-500/10'}`}>{errorFunny ? error : `⚠️ ${error}`}</p>}
                <button onClick={generate} disabled={loading}
                    className="w-full btn-primary justify-center disabled:opacity-50 disabled:transform-none">
                    {loading ? <><span className="animate-spin">🤖</span> {t('generating')}</> : t('generateBtn')}
                </button>
                {preview && (
                    <div className="space-y-2">
                        {notice && <p className="font-bold text-sm rounded-xl py-2 px-3 text-amber-300 bg-amber-500/10">📚 {notice}</p>}
                        <p className="text-green-400 font-bold text-sm">✅ {t('qsReady', { count: preview.length })}</p>
                        <div className="max-h-48 overflow-y-auto scrollbar-hide space-y-1.5">
                            {preview.map((q, i) => (
                                <div key={q.id} className="glass-blue p-2.5 rounded-xl">
                                    <p className="text-white text-sm font-bold">{i + 1}. {q.text || q.anagramWord || '...'}</p>
                                    {q.type === 'order' && q.orderItems && (
                                        <p className="text-white/40 text-xs mt-0.5">{q.orderItems.slice(0, 3).map(it => it.text).join(' → ')}{q.orderItems.length > 3 ? ' →...' : ''}</p>
                                    )}
                                    {q.type === 'match' && q.matchPairs && (
                                        <p className="text-white/40 text-xs mt-0.5">{q.matchPairs.length} ta juft</p>
                                    )}
                                </div>
                            ))}
                        </div>
                        <button onClick={() => { onImport(preview); onClose(); }}
                            className="w-full py-3 rounded-2xl font-extrabold text-white hover:scale-105 transition-all"
                            style={{ background: 'linear-gradient(135deg, #00E676, #009944)' }}>
                            {t('addBtn')}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

/* ── Tayyor savollar ombori Modal ── */
function BankModal({ onClose, onImport }: { onClose: () => void; onImport: (qs: QuizQuestion[]) => void }) {
    const t = useTranslations('TeacherCreate.Modals');
    const labels = t.raw('bank') as BankPickerLabels;

    const handlePicked = (qs: PickedQuestion[]) => {
        onImport(qs.map(q => ({
            id: uuidv4(),
            type: 'multiple' as QuestionType,
            text: q.text,
            options: q.options.map((o, i) => ({ text: o, isCorrect: i === q.correctIndex })),
            timeLimit: 20,
            explanation: q.explanation,
        })));
        onClose();
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(10px)' }}>
            <div className="glass w-full max-w-xl rounded-3xl p-6 space-y-4 max-h-[90vh] overflow-y-auto scrollbar-hide">
                <div className="flex items-center justify-between">
                    <h2 className="text-xl font-black text-white">{t('bankTitle')}</h2>
                    <button onClick={onClose} className="text-white/40 hover:text-white text-3xl">×</button>
                </div>
                <BankPicker labels={labels} onPicked={handlePicked} />
            </div>
        </div>
    );
}

/* ── Tashqi AI'dan import (ChatGPT, Gemini...) — barcha foydalanuvchilar uchun ── */
function ExternalModal({ onClose, onImport }: { onClose: () => void; onImport: (qs: QuizQuestion[]) => void }) {
    const t = useTranslations('TeacherCreate.Modals');
    const labels = t.raw('external') as ExternalImportLabels & { title: string };

    const handlePicked = (qs: ExternalQuestion[]) => {
        onImport(qs.map(q => ({
            id: uuidv4(),
            type: 'multiple' as QuestionType,
            text: q.text,
            options: q.options.map((o, i) => ({ text: o, isCorrect: i === q.correctIndex })),
            timeLimit: 20,
            explanation: q.explanation || undefined,
        })));
        onClose();
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(10px)' }}>
            <div className="glass w-full max-w-xl rounded-3xl p-6 space-y-4 max-h-[90vh] overflow-y-auto scrollbar-hide">
                <div className="flex items-center justify-between">
                    <h2 className="text-xl font-black text-white">{labels.title}</h2>
                    <button onClick={onClose} className="text-white/40 hover:text-white text-3xl">×</button>
                </div>
                <ExternalImport labels={labels} onPicked={handlePicked} />
            </div>
        </div>
    );
}

type ModalType = 'none' | 'ai' | 'file' | 'bank' | 'external';

export default function TeacherCreatePage() {
    const t = useTranslations('Common');
    return (
        <Suspense fallback={<div className="min-h-screen bg-host flex items-center justify-center"><p className="text-white/50 text-xl font-bold">{t('loading')}...</p></div>}>
            <TeacherCreateInner />
        </Suspense>
    );
}

function TeacherCreateInner() {
    const router = useRouter();
    const t = useTranslations('TeacherCreate');
    const searchParams = useSearchParams();
    const lockedModeQuery = searchParams.get('mode');
    const continuePin = searchParams?.get('continuePin');
    const preloadQuizId = searchParams?.get('quizId');

    const { isPro, plan } = useSubscription();
    const maxQ = isPro ? PLAN_LIMITS.pro.maxQuestions : PLAN_LIMITS.free.maxQuestions;
    const [title, setTitle] = useState('');

    const [lockedMode, setLockedMode] = useState<string | null>(lockedModeQuery);

    const [questions, setQuestions] = useState<QuizQuestion[]>(() => {
        let initialType: QuestionType = 'multiple';
        if (lockedModeQuery === 'order' || lockedModeQuery === 'match' || lockedModeQuery === 'blitz' || lockedModeQuery === 'anagram') {
            initialType = lockedModeQuery as QuestionType;
        } else if (lockedModeQuery === 'tezkor') {
            initialType = 'multiple';
        }

        let opts = MULTI_DEFAULTS();
        let ord = undefined;
        let mtch = undefined;
        if (initialType === 'order') ord = ORDER_DEFAULTS();
        if (initialType === 'match') mtch = MATCH_DEFAULTS();
        if (initialType === 'blitz') opts = BLITZ_DEFAULTS();

        return [{
            id: uuidv4(), type: initialType, text: '', options: opts, orderItems: ord, matchPairs: mtch,
            timeLimit: initialType === 'blitz' ? 5 : (initialType === 'anagram' ? 30 : 20)
        }];
    });

    const [active, setActive] = useState(0);
    const [errors, setErrors] = useState<string[]>([]);
    const [modal, setModal] = useState<ModalType>('none');

    // Team mode
    const [teamMode, setTeamMode] = useState(lockedModeQuery === 'team');
    const [teamCount, setTeamCount] = useState(3);
    const [teamNames, setTeamNames] = useState<string[]>(['', '', '', '', '', '']);

    // Teacher name for dashboard greeting
    const [teacherName, setTeacherName] = useState(() => {
        if (typeof window !== 'undefined') {
            return localStorage.getItem('zk_teacher_name') || '';
        }
        return '';
    });

    useEffect(() => {
        const saved = localStorage.getItem('zk_teacher_name') || '';
        setTeacherName(saved);
    }, []);

    // Pre-load quiz copied from library (data passed via sessionStorage)
    useEffect(() => {
        if (!preloadQuizId) return;
        try {
            const raw = sessionStorage.getItem('libraryPreload');
            if (!raw) return;
            const stored = JSON.parse(raw);
            if (stored.quizId !== preloadQuizId) return;
            sessionStorage.removeItem('libraryPreload');

            const qs: any[] = Array.isArray(stored.questions) ? stored.questions : [];
            if (qs.length === 0) return;

            setTitle(stored.title || '');
            setQuestions(qs.map((q: any) => {
                const type = (q.type as QuestionType) || 'multiple';
                const texts: string[] = (q.options || []).map((o: any) => typeof o === 'string' ? o : (o?.text || ''));
                // Kutubxonada saqlangan format (options/pairs) → tahrirlovchi formati (orderItems/matchPairs/anagramWord)
                const orderItems: OrderItem[] | undefined = type === 'order'
                    ? (q.orderItems ?? texts.map((text, i) => ({ text, imageUrl: q.optionImages?.[i] || undefined })))
                    : undefined;
                const matchPairs: MatchPair[] | undefined = type === 'match'
                    ? (q.matchPairs ?? (q.pairs || []).map((p: any) => ({
                        term: p.term || '', definition: p.definition || '',
                        termImage: p.termImage || undefined, definitionImage: p.definitionImage || undefined,
                    })))
                    : undefined;
                return {
                    id: uuidv4(),
                    type,
                    text: q.text || '',
                    options: type === 'order' || type === 'match' || type === 'anagram'
                        ? MULTI_DEFAULTS()
                        : (q.options || []).map((o: any, i: number) =>
                            typeof o === 'string'
                                ? { text: o, isCorrect: (q.correctOptions || []).includes(i) }
                                : { text: o.text || '', isCorrect: !!o.isCorrect }
                        ),
                    orderItems,
                    matchPairs,
                    anagramWord: type === 'anagram' ? (q.anagramWord ?? (texts[0] || '').toUpperCase()) : undefined,
                    imageUrl: q.imageUrl || undefined,
                    explanation: q.explanation || '',
                    timeLimit: q.timeLimit || 20,
                };
            }));
            setActive(0);
        } catch {}
    }, [preloadQuizId]);

    const saveTeacherName = (name: string) => {
        setTeacherName(name);
        if (name.trim()) localStorage.setItem('zk_teacher_name', name.trim());
    };

    const q = questions[active];

    const upQ = useCallback((patch: Partial<QuizQuestion>) => {
        setQuestions(prev => prev.map((x, i) => i === active ? { ...x, ...patch } : x));
    }, [active]);

    const setType = (type: QuestionType) => {
        if (type === 'order') {
            upQ({ type, orderItems: ORDER_DEFAULTS(), options: MULTI_DEFAULTS(), matchPairs: undefined });
        } else if (type === 'match') {
            upQ({ type, matchPairs: MATCH_DEFAULTS(), options: MULTI_DEFAULTS(), orderItems: undefined });
        } else if (type === 'blitz') {
            upQ({ type, options: BLITZ_DEFAULTS(), orderItems: undefined, matchPairs: undefined, timeLimit: 5 });
        } else if (type === 'anagram') {
            upQ({ type, options: MULTI_DEFAULTS(), orderItems: undefined, matchPairs: undefined, timeLimit: 30, anagramWord: '' });
        } else {
            upQ({ type, options: type === 'truefalse' ? TF_DEFAULTS() : MULTI_DEFAULTS(), orderItems: undefined, matchPairs: undefined });
        }
    };


    const setOptText = useCallback((oi: number, val: string) => {
        setQuestions(prev => prev.map((x, i) => {
            if (i !== active) return x;
            return { ...x, options: x.options.map((o, j) => j === oi ? { ...o, text: val } : o) };
        }));
    }, [active]);

    const toggleCorrect = useCallback((oi: number) => {
        setQuestions(prev => prev.map((x, i) => {
            if (i !== active) return x;
            return { ...x, options: x.options.map((o, j) => j === oi ? { ...o, isCorrect: !o.isCorrect } : o) };
        }));
    }, [active]);

    const addQ = () => {
        if (questions.length >= maxQ) {
            if (!isPro) setErrors([`Bepul tarif: max ${maxQ} ta savol. Pro versiyaga o'ting!`]);
            return;
        }
        let initialType: QuestionType = 'multiple';
        if (lockedMode === 'order' || lockedMode === 'match' || lockedMode === 'blitz' || lockedMode === 'anagram') {
            initialType = lockedMode as QuestionType;
        } else if (lockedMode === 'tezkor') {
            initialType = 'multiple';
        }

        let opts = MULTI_DEFAULTS();
        let ord = undefined;
        let mtch = undefined;
        if (initialType === 'order') ord = ORDER_DEFAULTS();
        if (initialType === 'match') mtch = MATCH_DEFAULTS();
        if (initialType === 'blitz') opts = BLITZ_DEFAULTS();

        const nq: QuizQuestion = {
            id: uuidv4(), type: initialType, text: '', options: opts, orderItems: ord, matchPairs: mtch,
            timeLimit: initialType === 'blitz' ? 5 : (initialType === 'anagram' ? 30 : 20)
        };
        setQuestions(p => [...p, nq]);
        setActive(questions.length);
    };

    const delQ = (idx: number) => {
        if (questions.length === 1) return;
        setQuestions(p => p.filter((_, i) => i !== idx));
        setActive(Math.max(0, idx - 1));
    };

    const importQuestions = (qs: QuizQuestion[]) => {
        const empty = questions.length === 1 && !questions[0].text.trim();
        const merged = empty ? qs : [...questions, ...qs];
        setQuestions(merged.slice(0, 50));
        setActive(0);
    };

    const validate = () => {
        const errs: string[] = [];
        if (questions.length === 0) errs.push('Kamida 1 ta savol qo\'shing');
        questions.forEach((q, i) => {
            if (!q.text.trim()) errs.push(`${i + 1}-savol bo'sh`);
            if (q.type === 'order') {
                const items = q.orderItems || [];
                const n = items.filter(it => it.text.trim()).length;
                if (n < 3) errs.push(`${i + 1}-savol: kamida 3 ta blok kerak`);
                if (n > 7) errs.push(`${i + 1}-savol: koʻpi bilan 7 ta blok`);
                const uniq = new Set(items.filter(it => it.text.trim()).map(it => it.text.trim().toLowerCase()));
                if (uniq.size < n) errs.push(`${i + 1}-savol: bloklar takrorlanmasin`);
            } else if (q.type === 'match') {
                const pairs = q.matchPairs || [];
                if (pairs.filter(p => p.term.trim() && p.definition.trim()).length < 2)
                    errs.push(`${i + 1}-savol: kamida 2 ta juft kerak`);
            } else if (q.type === 'blitz') {
                if (!q.options.some(o => o.isCorrect))
                    errs.push(`${i + 1}-savol: To'g'ri yoki Noto'g'rini belgilang`);
            } else if (q.type === 'anagram') {
                if (!q.anagramWord || q.anagramWord.trim().length < 2)
                    errs.push(`${i + 1}-savol: Yashirin so'z kamida 2 ta harf bo'lishi kerak`);
                if (!q.text.trim()) errs.push(`${i + 1}-savol: Maslahat matni kerak`);
            } else {

                if (!q.options.some(o => o.isCorrect)) errs.push(`${i + 1}-savolda to'g'ri javob yo'q`);
                if (q.type === 'multiple' && q.options.filter(o => o.text.trim()).length < 2)
                    errs.push(`${i + 1}-savolda kamida 2 variant kerak`);
            }
        });
        setErrors(errs);
        return errs.length === 0;
    };

    const startLobby = async () => {
        if (!validate()) return;
        const quiz = {
            title,
            teamMode,
            teamCount: teamMode ? teamCount : undefined,
            gameMode: lockedMode === 'tezkor' ? 'tezkor' : 'classic',
            questions: questions.map(q => {
                if (q.type === 'order') {
                    const items = (q.orderItems || []).filter(it => it.text.trim());
                    return {
                        id: q.id, type: 'order', text: q.text,
                        options: items.map(it => it.text),
                        optionImages: items.some(it => it.imageUrl) ? items.map(it => it.imageUrl || '') : undefined,
                        correctOptions: items.map((_, idx) => idx),
                        timeLimit: q.timeLimit, imageUrl: q.imageUrl, explanation: q.explanation || '',
                    };
                }
                if (q.type === 'match') {
                    const pairs = (q.matchPairs || []).filter(p => p.term.trim() && p.definition.trim());
                    return {
                        id: q.id, type: 'match', text: q.text,
                        options: [], correctOptions: [],
                        pairs: pairs.map(p => ({
                            term: p.term,
                            definition: p.definition,
                            termImage: p.termImage || undefined,
                            definitionImage: p.definitionImage || undefined,
                        })),
                        timeLimit: q.timeLimit, imageUrl: q.imageUrl, explanation: q.explanation || '',
                    };
                }
                if (q.type === 'blitz') {
                    return {
                        id: q.id, type: 'blitz', text: q.text,
                        options: ["TO'G'RI", "NOTO'G'RI"],
                        correctOptions: q.options.map((o, i) => o.isCorrect ? i : -1).filter(i => i !== -1),
                        timeLimit: q.timeLimit, imageUrl: q.imageUrl, explanation: q.explanation || '',
                    };
                }
                if (q.type === 'anagram') {
                    return {
                        id: q.id, type: 'anagram',
                        text: q.text, // clue sentence
                        options: [(q.anagramWord || '').toUpperCase().trim()], // word to find
                        correctOptions: [],
                        timeLimit: q.timeLimit, imageUrl: q.imageUrl, explanation: q.explanation || '',
                    };
                }

                return {
                    id: q.id, type: q.type, text: q.text,
                    options: q.options.map(o => o.text),
                    correctOptions: q.options.map((o, i) => o.isCorrect ? i : -1).filter(i => i !== -1),
                    timeLimit: q.timeLimit, imageUrl: q.imageUrl, explanation: q.explanation || '',
                };
            }),
        };
        sessionStorage.setItem('quiz', JSON.stringify(quiz));

        try {
            if (continuePin) {
                const res = await fetch('/api/game/add-questions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ pin: continuePin, quizTitle: title, questions: quiz.questions }),
                });
                const data = await res.json();
                if (!res.ok) { setErrors([data.error || "Xatolik"]); return; }
                sessionStorage.setItem('gamePin', continuePin);
                router.push('/teacher/lobby');
                return;
            }

            const res = await fetch('/api/game/create', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(quiz),
            });
            const data = await res.json();
            if (!res.ok) { setErrors([data.error || "Xatolik"]); return; }
            const pin = data.pin;
            sessionStorage.setItem('gamePin', pin);

            // If team mode: also set it up on the server
            if (teamMode) {
                await fetch('/api/game/team-setup', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        pin,
                        teamCount,
                        teamNames: teamNames.slice(0, teamCount).filter(n => n.trim()),
                    }),
                });
            }

            router.push('/teacher/lobby');
        } catch (e) {
            console.error(e);
            setErrors(["Server bilan bog'lanishda xatolik"]);
        }
    };

    const [saving, setSaving] = useState(false);

    // Savollarni "Topshiriq" (QR/havola orqali istalgan vaqtda yechish) rejimiga o'tkazish.
    // Faqat 4 variantli, bitta to'g'ri javobli savollar mos keladi.
    const makeAssignment = () => {
        const usable = questions
            .filter(q => q.type === 'multiple' && q.text.trim().length >= 3
                && q.options.length === 4 && q.options.every(o => o.text.trim())
                && q.options.filter(o => o.isCorrect).length === 1)
            .map(q => ({
                text: q.text.trim(),
                options: q.options.map(o => o.text.trim()),
                correctIndex: q.options.findIndex(o => o.isCorrect),
                explanation: q.explanation?.trim() || '',
            }));
        if (usable.length === 0) {
            alert("Topshiriq uchun 4 variantli va bitta toʻgʻri javobi belgilangan savollar kerak.");
            return;
        }
        const skipped = questions.length - usable.length;
        if (skipped > 0 && !confirm(`${skipped} ta savol mos emas (4 variant va bitta toʻgʻri javob kerak) — ular qoʻshilmaydi. Davom etamizmi?`)) return;
        sessionStorage.setItem('assignmentPreload', JSON.stringify({ title, questions: usable }));
        router.push('/teacher/assignments/new');
    };

    const saveToLibrary = async () => {
        if (!validate()) return;
        setSaving(true);
        // Build the quiz object similarly to startLobby to ensure all custom formats are mapped
        const quiz = {
            title: title || 'Mening O\'yinim',
            teamMode,
            teamCount: teamMode ? teamCount : undefined,
            questions: questions.map(q => {
               if (q.type === 'order') {
                    const items = (q.orderItems || []).filter(it => it.text.trim());
                    return {
                        id: q.id, type: 'order', text: q.text,
                        options: items.map(it => it.text),
                        optionImages: items.some(it => it.imageUrl) ? items.map(it => it.imageUrl || '') : undefined,
                        correctOptions: items.map((_, idx) => idx),
                        timeLimit: q.timeLimit, imageUrl: q.imageUrl, explanation: q.explanation || '',
                    };
                }
                if (q.type === 'match') {
                    const pairs = (q.matchPairs || []).filter(p => p.term.trim() && p.definition.trim());
                    return {
                        id: q.id, type: 'match', text: q.text,
                        options: [], correctOptions: [],
                        pairs: pairs.map(p => ({
                            term: p.term,
                            definition: p.definition,
                            termImage: p.termImage || undefined,
                            definitionImage: p.definitionImage || undefined,
                        })),
                        timeLimit: q.timeLimit, imageUrl: q.imageUrl, explanation: q.explanation || '',
                    };
                }
                if (q.type === 'blitz') {
                    return {
                        id: q.id, type: 'blitz', text: q.text,
                        options: ["TO'G'RI", "NOTO'G'RI"],
                        correctOptions: q.options.map((o, i) => o.isCorrect ? i : -1).filter(i => i !== -1),
                        timeLimit: q.timeLimit, imageUrl: q.imageUrl, explanation: q.explanation || '',
                    };
                }
                if (q.type === 'anagram') {
                    return {
                        id: q.id, type: 'anagram',
                        text: q.text, options: [(q.anagramWord || '').toUpperCase().trim()],
                        correctOptions: [],
                        timeLimit: q.timeLimit, imageUrl: q.imageUrl, explanation: q.explanation || '',
                    };
                }

                return {
                    id: q.id, type: q.type, text: q.text,
                    options: q.options.map(o => o.text),
                    correctOptions: q.options.map((o, i) => o.isCorrect ? i : -1).filter(i => i !== -1),
                    timeLimit: q.timeLimit, imageUrl: q.imageUrl, explanation: q.explanation || '',
                };
            })
        };

        try {
            const res = await fetch('/api/quiz/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(quiz)
            });
            const data = await res.json();
            if (res.ok) {
                alert('Muvaffaqiyatli! O\'yin "Mening O\'yinlarim" sahifasiga saqlandi.');
            } else {
                setErrors([data.error || 'Saqlash xatosi. Avval platformada Registratsiyadan o\'ting!']);
            }
        } catch (e) {
            setErrors(["Server bilan aloqa uzildi"]);
        }
        setSaving(false);
    };

    return (
        <div className="bg-host min-h-screen">
            {modal === 'ai' && <AIModal onClose={() => setModal('none')} onImport={importQuestions} gameType={lockedMode === 'team' ? 'team' : lockedMode || q.type || 'multiple'} />}
            {modal === 'file' && <FileModal onClose={() => setModal('none')} onImport={importQuestions} />}
            {modal === 'bank' && <BankModal onClose={() => setModal('none')} onImport={importQuestions} />}
            {modal === 'external' && <ExternalModal onClose={() => setModal('none')} onImport={importQuestions} />}

            {/* Header */}
            <header className="flex items-center gap-3 p-4 border-b border-white/10 flex-wrap">
                <button onClick={() => router.push('/')} className="text-white/50 hover:text-white text-2xl transition-colors">←</button>
                <span className="text-xl font-black text-white">
                    {continuePin ?
                        <span className="text-[#00E676]">{t('TopBar.newQuestions')} <span className="opacity-50 text-sm">({continuePin})</span></span>
                        : lockedMode === 'classic' ? 'Zukkoo'
                            : lockedMode === 'order' ? 'Mantiqiy Zanjir'
                                : lockedMode === 'match' ? 'Terminlar Jangi'
                                    : lockedMode === 'blitz' ? 'Bliz-Sohat'
                                        : lockedMode === 'anagram' ? 'Yashirin Kod'
                                            : lockedMode === 'team' ? 'Jamoaviy Qutqaruv'
                                                : <><span className="text-xl font-black text-white">Zukk<span className="logo-z">oo</span></span></>}
                </span>
                {isPro && <CrownBadge />}
                <span className="text-white/30">·</span>
                {/* Title input - only show when creating a new game */}
                {!continuePin && (
                    <input value={title} onChange={e => setTitle(e.target.value)}
                        placeholder={t('Editor.quizName')}
                        className="input-game flex-1 min-w-48 max-w-xs text-sm border-none focus:ring-2 focus:ring-blue-500/50"
                        style={{ textAlign: 'left', padding: '10px 16px', borderRadius: '12px' }} />
                )}
                <input value={teacherName} onChange={e => saveTeacherName(e.target.value)}
                    placeholder={t('Editor.yourName')}
                    className="input-game min-w-28 max-w-[140px] text-sm"
                    style={{ textAlign: 'left', padding: '10px 14px', borderRadius: '12px', display: isPro ? 'block' : 'none' }} />
                <div className="ml-auto flex items-center gap-2">
                    {!continuePin && !['order', 'match', 'blitz', 'anagram'].includes(lockedMode ?? '') && (
                        <button onClick={makeAssignment} title="Savollarni QR/havola orqali istalgan vaqtda yechiladigan topshiriqqa aylantirish"
                            className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl font-bold text-sm transition-all hover:scale-105"
                            style={{ background: 'rgba(0,230,118,0.12)', border: '1px solid rgba(0,230,118,0.3)', color: '#6ee7b7' }}>
                            📅 Topshiriq qilish
                        </button>
                    )}
                    <button onClick={() => router.push('/teacher/quizzes')}
                        className="hidden md:flex items-center gap-1.5 px-3 py-2.5 rounded-xl font-bold text-sm text-white/50 hover:text-white transition-all bg-white/5 hover:bg-white/10 mr-1">
                        📚 Savollarim
                    </button>
                    {SHOW_AUTHOR_PAGE && (
                        <button onClick={() => router.push('/muallif')}
                            className="hidden md:flex items-center gap-1.5 px-3 py-2.5 rounded-xl font-bold text-sm text-white/50 hover:text-white transition-all bg-white/5 hover:bg-white/10 mr-2">
                            {t('TopBar.author')}
                        </button>
                    )}
                    {/* Tayyor savollar ombori — faqat ko'p tanlovli rejimlarda */}
                    {!['order', 'match', 'blitz', 'anagram'].includes(lockedMode ?? '') && (
                        <button onClick={() => setModal('bank')}
                            className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl font-bold text-sm transition-all hover:scale-105"
                            style={{ background: 'rgba(236,72,153,0.15)', border: '1px solid rgba(236,72,153,0.3)', color: '#f472b6' }}>
                            {t('TopBar.bank')}
                        </button>
                    )}
                    {/* Tashqi AI'dan tayyor savollarni joylash — hamma uchun bepul */}
                    {!['order', 'match', 'blitz', 'anagram'].includes(lockedMode ?? '') && (
                        <button onClick={() => setModal('external')}
                            className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl font-bold text-sm transition-all hover:scale-105"
                            style={{ background: 'rgba(234,179,8,0.15)', border: '1px solid rgba(234,179,8,0.3)', color: '#facc15' }}>
                            {t('TopBar.external')}
                        </button>
                    )}
                    {/* File upload — Pro only */}
                    {isPro ? (
                        <button onClick={() => setModal('file')}
                            className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl font-bold text-sm transition-all hover:scale-105"
                            style={{ background: 'rgba(0,230,118,0.15)', border: '1px solid rgba(0,230,118,0.3)', color: '#00E676' }}>
                            {t('TopBar.file')}
                        </button>
                    ) : (
                        <button onClick={() => router.push('/pricing')}
                            className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl font-bold text-sm transition-all hover:scale-105 opacity-60"
                            title="Pro xususiyat"
                            style={{ background: 'rgba(255,215,0,0.1)', border: '1px solid rgba(255,215,0,0.3)', color: '#FFD700' }}>
                            {t('TopBar.file')} <ProLock />
                        </button>
                    )}
                    {/* AI text — Pro only */}
                    {isPro ? (
                        <button onClick={() => setModal('ai')}
                            className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl font-bold text-sm transition-all hover:scale-105"
                            style={{ background: 'rgba(0,86,179,0.2)', border: '1px solid rgba(0,86,179,0.4)', color: '#60a5fa' }}>
                            {t('TopBar.ai')}
                        </button>
                    ) : (
                        <button onClick={() => router.push('/pricing')}
                            className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl font-bold text-sm transition-all hover:scale-105 opacity-60"
                            title="Pro xususiyat"
                            style={{ background: 'rgba(255,215,0,0.1)', border: '1px solid rgba(255,215,0,0.3)', color: '#FFD700' }}>
                            {t('TopBar.ai')} <ProLock />
                        </button>
                    )}
                    
                    {/* Yangi SAQLASH tugmasi */}
                    <button onClick={saveToLibrary} disabled={saving} 
                        className="bg-white/10 hover:bg-white/20 text-white font-bold text-sm px-4 py-2.5 rounded-xl border border-white/20 transition-all flex items-center gap-2">
                        {saving ? <span className="animate-spin">⏳</span> : '💾'} Savollarni Saqlash
                    </button>

                    <button onClick={startLobby} className="btn-primary text-sm px-5 py-2.5">
                        {continuePin ? t('TopBar.continue') : t('TopBar.lobby')}
                    </button>
                </div>
            </header>

            <div className="flex flex-col lg:flex-row">
                {/* Sidebar — scrollable, up to 50 */}
                <aside className="lg:w-64 p-4 border-b lg:border-b-0 lg:border-r border-white/10 flex flex-col gap-3">
                    <p className="text-white/40 font-bold text-xs">
                        SAVOLLAR ({questions.length}/{maxQ})
                        {!isPro && <span className="ml-1.5 text-yellow-500">· Bepul: max 10</span>}
                    </p>
                    <div className="space-y-1.5 overflow-y-auto scrollbar-hide" style={{ maxHeight: 'calc(100vh - 220px)' }}>
                        {questions.map((q, i) => (
                            <div key={q.id} onClick={() => setActive(i)}
                                className="flex items-center gap-2 p-2.5 rounded-xl cursor-pointer transition-all group"
                                style={{
                                    background: active === i ? 'rgba(0,86,179,0.2)' : 'rgba(255,255,255,0.04)',
                                    border: `1px solid ${active === i ? 'rgba(0,86,179,0.5)' : 'transparent'}`
                                }}>
                                <span className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0"
                                    style={{ background: active === i ? '#0056b3' : 'rgba(255,255,255,0.1)' }}>{i + 1}</span>
                                <span className="flex-1 text-xs font-bold text-white/60 truncate">{q.text || 'Savol...'}</span>
                                <span className="text-xs px-1 py-0.5 rounded font-bold shrink-0"
                                    style={{
                                        background: q.type === 'truefalse' ? 'rgba(0,230,118,0.15)' : q.type === 'order' ? 'rgba(255,215,0,0.15)' : q.type === 'match' ? 'rgba(167,139,250,0.15)' : q.type === 'blitz' ? 'rgba(239,68,68,0.15)' : q.type === 'anagram' ? 'rgba(99,102,241,0.15)' : 'rgba(0,86,179,0.15)',
                                        color: q.type === 'truefalse' ? '#00E676' : q.type === 'order' ? '#FFD700' : q.type === 'match' ? '#a78bfa' : q.type === 'blitz' ? '#f87171' : q.type === 'anagram' ? '#818cf8' : '#60a5fa'
                                    }}>
                                    {q.type === 'truefalse' ? 'T/F' : q.type === 'order' ? 'ZN' : q.type === 'match' ? 'MG' : q.type === 'blitz' ? '⚡BS' : q.type === 'anagram' ? '🔐ANG' : 'MC'}
                                </span>
                                {questions.length > 1 && (
                                    <button onClick={e => { e.stopPropagation(); delQ(i); }}
                                        className="opacity-0 group-hover:opacity-100 text-red-400 text-base leading-none transition-opacity shrink-0">×</button>
                                )}
                            </div>
                        ))}
                    </div>
                    {questions.length < maxQ && (
                        <button onClick={addQ}
                            className="w-full p-2.5 rounded-xl border border-dashed border-white/20 text-white/40 hover:text-white hover:border-white/30 text-xs font-bold transition-all">
                            {t('Editor.addQuestion')}
                        </button>
                    )}
                    {!isPro && questions.length >= maxQ && (
                        <button onClick={() => router.push('/pricing')}
                            className="w-full p-2.5 rounded-xl text-xs font-bold transition-all hover:scale-105"
                            style={{ background: 'rgba(255,215,0,0.1)', border: '1px solid rgba(255,215,0,0.3)', color: '#FFD700' }}>
                            {t('Editor.proMax50')}
                        </button>
                    )}

                    {/* ── Jamoaviy Qutqaruv Panel ── */}
                    {lockedMode === 'team' || lockedMode === null ? (
                        <div className="mt-4 space-y-3">
                            <button
                                onClick={() => setTeamMode(t => !t)}
                                disabled={lockedMode === 'team'}
                                className="w-full flex items-center justify-between px-3 py-3 rounded-2xl font-bold text-sm transition-all"
                                style={{
                                    background: teamMode ? 'linear-gradient(135deg,rgba(99,102,241,0.25),rgba(139,92,246,0.15))' : 'rgba(255,255,255,0.05)',
                                    border: teamMode ? '1px solid rgba(99,102,241,0.5)' : '1px solid rgba(255,255,255,0.1)',
                                    color: teamMode ? '#818cf8' : 'rgba(255,255,255,0.4)',
                                    opacity: lockedMode === 'team' ? 1 : undefined,
                                    cursor: lockedMode === 'team' ? 'default' : 'pointer',
                                }}>
                                <span>🏁 Jamoaviy Qutqaruv</span>
                                <span className="text-lg">{teamMode ? '✅' : '⬜'}</span>
                            </button>

                            {teamMode && (
                                <div className="space-y-3 px-1">
                                    <div>
                                        <p className="text-white/40 font-bold text-xs mb-1.5">JAMOA SONI</p>
                                        <div className="flex gap-2">
                                            {[2, 3, 4, 5, 6].map(n => (
                                                <button key={n} onClick={() => setTeamCount(n)}
                                                    className="flex-1 py-2 rounded-xl font-black text-sm transition-all"
                                                    style={teamCount === n
                                                        ? { background: 'linear-gradient(135deg,#3730a3,#6366f1)', color: 'white' }
                                                        : { background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.4)' }}>
                                                    {n}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Pro: custom team names */}
                                    {isPro ? (
                                        <div className="space-y-1.5">
                                            <p className="text-white/40 font-bold text-xs">JAMOA NOMLARI (ixtiyoriy)</p>
                                            {Array.from({ length: teamCount }, (_, i) => (
                                                <input key={i}
                                                    value={teamNames[i] || ''}
                                                    onChange={e => {
                                                        const next = [...teamNames];
                                                        next[i] = e.target.value;
                                                        setTeamNames(next);
                                                    }}
                                                    placeholder={['Koderlar', 'Hakerlar', 'Analitiklar', 'Dizaynerlar', 'Menejerlar', 'Tadqiqotchilar'][i]}
                                                    className="w-full glass px-3 py-2 rounded-xl font-bold text-sm outline-none text-white/80"
                                                    style={{ border: '1px solid rgba(99,102,241,0.3)' }}
                                                />
                                            ))}
                                        </div>
                                    ) : (
                                        <button onClick={() => router.push('/pricing')}
                                            className="w-full py-2 rounded-xl text-xs font-bold text-center transition-all hover:scale-105"
                                            style={{ background: 'rgba(255,215,0,0.1)', border: '1px solid rgba(255,215,0,0.25)', color: '#FFD700' }}>
                                            👑 Pro → Jamoa nomlarini o&apos;zgartirish
                                        </button>
                                    )}

                                    <div className="glass p-2.5 rounded-xl" style={{ border: '1px solid rgba(99,102,241,0.2)' }}>
                                        <p className="text-white/40 text-xs font-bold">
                                            🏁 Talabalar tasodifiy jamoalarga bo&apos;linadi.<br />
                                            ❤️ Xato = jamoa joni −10%<br />
                                            🔥 Butun jamoa to&apos;g'ri → Combo +100 ball
                                        </p>
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : null}
                </aside>

                {/* Editor */}
                <main className="flex-1 p-4 md:p-8 space-y-5">
                    {/* Type toggle */}
                    {(lockedMode === 'classic' || lockedMode === 'team' || lockedMode === null) && (
                        <div className="flex items-center gap-3 flex-wrap">
                            <span className="text-white/40 font-bold text-sm">{t('Editor.format')}</span>
                            {([
                                ['multiple', t('Editor.mcq')],
                                ['truefalse', t('Editor.tf')],
                                ['order', t('Editor.order')],
                                ['match', t('Editor.match')],
                                ['blitz', t('Editor.blitz')],
                                ['anagram', t('Editor.anagram')],
                            ] as [QuestionType, string][])
                                .filter(([t]) => {
                                    if (lockedMode === 'classic') return t === 'multiple' || t === 'truefalse';
                                    return true;
                                })
                                .map(([t, l]) => (
                                    <button key={t} onClick={() => setType(t)}
                                        className="px-4 py-2 rounded-xl font-bold text-sm transition-all"
                                        style={q.type === t
                                            ? { background: t === 'order' ? 'linear-gradient(135deg,#B8860B,#FFD700)' : t === 'match' ? 'linear-gradient(135deg,#6d28d9,#a78bfa)' : t === 'blitz' ? 'linear-gradient(135deg,#b91c1c,#ef4444)' : t === 'anagram' ? 'linear-gradient(135deg,#3730a3,#6366f1)' : '#0056b3', color: 'white', boxShadow: '0 4px 16px rgba(0,86,179,0.4)' }
                                            : { background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.5)' }}>
                                        {l}
                                    </button>
                                ))}
                        </div>
                    )}

                    {/* Question text */}
                    <div className="glass p-5 space-y-4">
                        <label className="text-white/40 font-bold text-xs">{t('Editor.questionNo', { number: active + 1 })}</label>
                        <textarea value={q.text} onChange={e => upQ({ text: e.target.value })}
                            placeholder={t('Editor.enterQuestion')}
                            className="w-full bg-transparent text-white text-xl font-bold outline-none resize-none placeholder-white/20" rows={3} />

                        {/* Explanation */}
                        <div>
                            <label className="text-white/40 font-bold text-xs block mb-1.5">{t('Editor.explanation')}</label>
                            <input value={q.explanation || ''} onChange={e => upQ({ explanation: e.target.value })}
                                placeholder={t('Editor.explanationPlaceholder')}
                                className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white/60 text-sm outline-none focus:border-blue-500 transition-colors" />
                        </div>

                        <div className="flex flex-wrap gap-4">
                            <div>
                                <label className="text-white/40 text-xs font-bold block mb-1">{t('Editor.imgUrl')}</label>
                                <input value={q.imageUrl || ''} onChange={e => upQ({ imageUrl: e.target.value })}
                                    placeholder="https://..." className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white/60 text-sm outline-none w-52" />
                            </div>
                            <div>
                                <label className="text-white/40 text-xs font-bold block mb-1">{t('Editor.timeLimit')}</label>
                                <div className="flex flex-wrap gap-1.5">
                                    {(q.type === 'blitz' ? BLITZ_TIME_OPTIONS : TIME_OPTIONS).map(t => (
                                        <button key={t} onClick={() => upQ({ timeLimit: t })}
                                            className="px-2.5 py-1.5 rounded-lg font-bold text-xs transition-all"
                                            style={q.timeLimit === t ? { background: '#FF1744', color: 'white' } : { background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.5)' }}>
                                            {t}s
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {q.imageUrl && <img src={q.imageUrl} alt="" loading="lazy" decoding="async" className="h-28 rounded-xl object-cover" />}
                    </div>

                    {/* Options — MCQ / TrueFalse only */}
                    {(q.type === 'multiple' || q.type === 'truefalse') && (
                        <div className={`grid gap-4 ${q.type === 'truefalse' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 md:grid-cols-2'}`}>
                            {q.options.map((opt, i) => (
                                <div key={i} className={`flex items-center gap-3 p-4 rounded-2xl ${OPTION_COLORS[i % 4].cls}`}
                                    style={{ outline: opt.isCorrect ? '3px solid white' : 'none', outlineOffset: '3px' }}>
                                    <span className="text-2xl shrink-0">{OPTION_COLORS[i % 4].icon}</span>
                                    {q.type === 'truefalse' ? (
                                        <span className="flex-1 text-white font-extrabold text-lg">{opt.text}</span>
                                    ) : (
                                        <input value={opt.text} onChange={e => setOptText(i, e.target.value)}
                                            placeholder={t('Editor.variant', { index: i + 1 })}
                                            className="flex-1 bg-transparent text-white font-bold text-base outline-none placeholder-white/40" />
                                    )}
                                    <button onClick={() => toggleCorrect(i)} className="text-2xl shrink-0 hover:scale-110 transition-transform">
                                        {opt.isCorrect ? '✅' : '⬜'}
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Order editor — Mantiqiy Zanjir */}
                    {q.type === 'order' && (
                        <div className="space-y-3">
                            <div className="flex items-center gap-2">
                                <p className="text-white/40 font-bold text-xs tracking-widest">TO&apos;G&apos;RI TARTIB — birinchidan oxirgisigacha (3–7 ta blok)</p>
                                <span className="text-yellow-400 text-xs font-black">🔗</span>
                            </div>
                            {(q.orderItems || ORDER_DEFAULTS()).map((item, idx) => (
                                <div key={idx} className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-xl flex items-center justify-center text-sm font-black shrink-0"
                                        style={{ background: 'rgba(255,215,0,0.15)', color: '#FFD700', border: '1px solid rgba(255,215,0,0.3)' }}>
                                        {idx + 1}
                                    </div>
                                    <input
                                        value={item.text}
                                        onChange={e => {
                                            const items = [...(q.orderItems || ORDER_DEFAULTS())];
                                            items[idx] = { ...items[idx], text: e.target.value };
                                            upQ({ orderItems: items });
                                        }}
                                        placeholder={`${idx + 1}-qadam yoki element...`}
                                        className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white font-bold text-sm outline-none focus:border-yellow-500 transition-colors"
                                    />
                                    {/* Pro: image URL per item */}
                                    {isPro && (
                                        <input
                                            value={item.imageUrl || ''}
                                            onChange={e => {
                                                const items = [...(q.orderItems || ORDER_DEFAULTS())];
                                                items[idx] = { ...items[idx], imageUrl: e.target.value };
                                                upQ({ orderItems: items });
                                            }}
                                            placeholder="Rasm URL..."
                                            className="w-32 bg-white/5 border border-white/10 rounded-xl px-2 py-2.5 text-white/50 text-xs outline-none focus:border-yellow-500 transition-colors"
                                        />
                                    )}
                                    {!isPro && (
                                        <button onClick={() => router.push('/pricing')}
                                            className="flex items-center gap-1 px-2 py-2 rounded-xl text-xs font-bold opacity-50 hover:opacity-80 transition-opacity"
                                            title="Pro: Rasmli blokllar"
                                            style={{ background: 'rgba(255,215,0,0.1)', color: '#FFD700' }}>
                                            🖼️ <ProLock />
                                        </button>
                                    )}
                                    {(q.orderItems || []).length > 3 && (
                                        <button onClick={() => {
                                            const items = (q.orderItems || ORDER_DEFAULTS()).filter((_, i) => i !== idx);
                                            upQ({ orderItems: items });
                                        }} className="text-red-400 hover:text-red-300 text-lg font-bold transition-colors">×</button>
                                    )}
                                </div>
                            ))}
                            {(q.orderItems || ORDER_DEFAULTS()).length < 7 && (
                                <button onClick={() => upQ({ orderItems: [...(q.orderItems || ORDER_DEFAULTS()), { text: '' }] })}
                                    className="w-full py-2.5 rounded-xl border border-dashed text-xs font-bold transition-all hover:scale-105"
                                    style={{ borderColor: 'rgba(255,215,0,0.3)', color: 'rgba(255,215,0,0.6)' }}>
                                    + Blok qo&apos;shish (maks 7)
                                </button>
                            )}
                            <div className="glass-blue p-3 rounded-xl">
                                <p className="text-white/50 text-xs font-bold">💡 O&apos;quvchilarga bloklar aralash ko&apos;rsatiladi. Qisman to&apos;g&apos;ri tartib ham ball oladi (masalan, bitta blok joyidan siljigan bo&apos;lsa).</p>
                            </div>
                        </div>
                    )}

                    {/* Match editor — Terminlar Jangi */}
                    {q.type === 'match' && (
                        <div className="space-y-3">
                            <div className="flex items-center gap-2">
                                <p className="text-white/40 font-bold text-xs tracking-widest">ATAMA ↔ TA&apos;RIF JUFTLARI</p>
                                <span className="text-purple-400 text-xs font-black">💎</span>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <p className="text-blue-400 font-black text-xs text-center">ATAMA (Term)</p>
                                <p className="text-purple-400 font-black text-xs text-center">TA&apos;RIF (Definition)</p>
                            </div>
                            {(q.matchPairs || MATCH_DEFAULTS()).map((pair, idx) => (
                                <div key={idx} className="space-y-1.5">
                                    <div className="flex items-center gap-2">
                                        <div className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-black shrink-0"
                                            style={{ background: 'rgba(167,139,250,0.15)', color: '#a78bfa', border: '1px solid rgba(167,139,250,0.3)' }}>
                                            {idx + 1}
                                        </div>
                                        <div className="grid grid-cols-2 gap-2 flex-1">
                                            <input
                                                value={pair.term}
                                                onChange={e => {
                                                    const pairs = [...(q.matchPairs || MATCH_DEFAULTS())];
                                                    pairs[idx] = { ...pairs[idx], term: e.target.value };
                                                    upQ({ matchPairs: pairs });
                                                }}
                                                placeholder={`Atama ${idx + 1}...`}
                                                className="bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white font-bold text-sm outline-none focus:border-blue-500 transition-colors"
                                            />
                                            <input
                                                value={pair.definition}
                                                onChange={e => {
                                                    const pairs = [...(q.matchPairs || MATCH_DEFAULTS())];
                                                    pairs[idx] = { ...pairs[idx], definition: e.target.value };
                                                    upQ({ matchPairs: pairs });
                                                }}
                                                placeholder={`Ta'rif ${idx + 1}...`}
                                                className="bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white font-bold text-sm outline-none focus:border-purple-500 transition-colors"
                                            />
                                        </div>
                                        {(q.matchPairs || []).length > 2 && (
                                            <button onClick={() => {
                                                const pairs = (q.matchPairs || MATCH_DEFAULTS()).filter((_, i) => i !== idx);
                                                upQ({ matchPairs: pairs });
                                            }} className="text-red-400 hover:text-red-300 text-xl font-bold shrink-0 transition-colors">×</button>
                                        )}
                                    </div>
                                    {isPro ? (
                                        <div className="grid grid-cols-2 gap-2 pl-9">
                                            <input value={pair.termImage || ''}
                                                onChange={e => { const p = [...(q.matchPairs || MATCH_DEFAULTS())]; p[idx] = { ...p[idx], termImage: e.target.value }; upQ({ matchPairs: p }); }}
                                                placeholder="Atama rasm URL..." className="bg-white/5 border border-white/10 rounded-xl px-2 py-1.5 text-white/50 text-xs outline-none focus:border-blue-500" />
                                            <input value={pair.definitionImage || ''}
                                                onChange={e => { const p = [...(q.matchPairs || MATCH_DEFAULTS())]; p[idx] = { ...p[idx], definitionImage: e.target.value }; upQ({ matchPairs: p }); }}
                                                placeholder="Ta'rif rasm URL..." className="bg-white/5 border border-white/10 rounded-xl px-2 py-1.5 text-white/50 text-xs outline-none focus:border-purple-500" />
                                        </div>
                                    ) : (
                                        <div className="pl-9">
                                            <button onClick={() => router.push('/pricing')}
                                                className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold opacity-40 hover:opacity-70 transition-opacity"
                                                style={{ background: 'rgba(167,139,250,0.1)', color: '#a78bfa' }}>
                                                🖼️ Rasm qo&apos;shish <ProLock />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ))}
                            {(q.matchPairs || MATCH_DEFAULTS()).length < 8 && (
                                <button onClick={() => upQ({ matchPairs: [...(q.matchPairs || MATCH_DEFAULTS()), { term: '', definition: '' }] })}
                                    className="w-full py-2.5 rounded-xl border border-dashed text-xs font-bold transition-all hover:scale-105"
                                    style={{ borderColor: 'rgba(167,139,250,0.3)', color: 'rgba(167,139,250,0.6)' }}>
                                    + Juft qo&apos;shish (maks 8)
                                </button>
                            )}
                            <div className="glass p-3 rounded-xl" style={{ border: '1px solid rgba(167,139,250,0.2)' }}>
                                <p className="text-white/50 text-xs font-bold">💡 Talabalar atama va ta&apos;riflarni aralashtrilgan holda ko&apos;radi — mos juftlikni bosib topadi.</p>
                            </div>
                        </div>
                    )}

                    {/* Blitz editor — Bliz-Sohat */}
                    {q.type === 'blitz' && (
                        <div className="space-y-4">
                            <div className="flex items-center gap-2">
                                <p className="text-white/40 font-bold text-xs tracking-widest">TO'G'RI JAVOBNI BELGILANG</p>
                                <span className="text-red-400 text-xs font-black">⚡</span>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                {/* TO'G'RI */}
                                <button onClick={() => upQ({ options: [{ text: "TO'G'RI", isCorrect: true }, { text: "NOTO'G'RI", isCorrect: false }] })}
                                    className="flex flex-col items-center justify-center gap-3 p-6 rounded-2xl transition-all hover:scale-105"
                                    style={{
                                        background: q.options[0]?.isCorrect ? 'linear-gradient(135deg,#15803d,#22c55e)' : 'rgba(34,197,94,0.08)',
                                        border: q.options[0]?.isCorrect ? 'none' : '2px dashed rgba(34,197,94,0.3)',
                                        boxShadow: q.options[0]?.isCorrect ? '0 8px 32px rgba(34,197,94,0.3)' : 'none',
                                    }}>
                                    <span className="text-4xl">✅</span>
                                    <span className="font-black text-white text-xl">TO&apos;G&apos;RI</span>
                                    <span className="text-2xl">{q.options[0]?.isCorrect ? '✅' : '⬜'}</span>
                                </button>
                                {/* NOTO'G'RI */}
                                <button onClick={() => upQ({ options: [{ text: "TO'G'RI", isCorrect: false }, { text: "NOTO'G'RI", isCorrect: true }] })}
                                    className="flex flex-col items-center justify-center gap-3 p-6 rounded-2xl transition-all hover:scale-105"
                                    style={{
                                        background: q.options[1]?.isCorrect ? 'linear-gradient(135deg,#b91c1c,#ef4444)' : 'rgba(239,68,68,0.08)',
                                        border: q.options[1]?.isCorrect ? 'none' : '2px dashed rgba(239,68,68,0.3)',
                                        boxShadow: q.options[1]?.isCorrect ? '0 8px 32px rgba(239,68,68,0.3)' : 'none',
                                    }}>
                                    <span className="text-4xl">❌</span>
                                    <span className="font-black text-white text-xl">NOTO&apos;G&apos;RI</span>
                                    <span className="text-2xl">{q.options[1]?.isCorrect ? '✅' : '⬜'}</span>
                                </button>
                            </div>
                            <div className="glass p-3 rounded-xl" style={{ border: '1px solid rgba(239,68,68,0.2)' }}>
                                <p className="text-white/50 text-xs font-bold">⚡ Bliz rejimi: {q.timeLimit}s vaqt. Ballar: 100 × 1.5^(streak-1). Seriyali to&apos;g&apos;ri javoblar uchun eksponensial ko&apos;paytiruvchi!</p>
                            </div>
                        </div>
                    )}

                    {/* Anagram editor — Yashirin Kod */}
                    {q.type === 'anagram' && (
                        <div className="space-y-4">
                            <div className="flex items-center gap-2">
                                <p className="text-white/40 font-bold text-xs tracking-widest">YASHIRIN SO&apos;Z VA MASLAHAT</p>
                                <span className="text-indigo-400 text-xs font-black">🔐</span>
                            </div>

                            {/* Clue — already in the main question textarea, explain it */}
                            <div className="glass p-3 rounded-xl" style={{ border: '1px solid rgba(99,102,241,0.25)' }}>
                                <p className="text-white/50 text-xs font-bold">💬 Yuqoridagi &quot;Savol matni&quot; — bu maslahat (clue). Talabalar uni ko&apos;rgan holda so&apos;zni tiklashadi.</p>
                            </div>

                            {/* Hidden word input */}
                            <div className="space-y-1">
                                <label className="text-indigo-300 font-bold text-xs tracking-widest">YASHIRIN SO&apos;Z (Talabalar ko&apos;rmaydi)</label>
                                <input
                                    type="text"
                                    value={q.anagramWord || ''}
                                    onChange={e => upQ({ anagramWord: e.target.value.toUpperCase() })}
                                    placeholder="Masalan: RESPUBLIKA"
                                    maxLength={20}
                                    className="w-full glass px-4 py-3 rounded-xl font-black text-xl tracking-widest outline-none transition-all"
                                    style={{
                                        border: '2px solid rgba(99,102,241,0.4)',
                                        color: '#818cf8',
                                        background: 'rgba(99,102,241,0.08)',
                                        letterSpacing: '0.2em',
                                    }}
                                />
                                {q.anagramWord && (
                                    <p className="text-white/30 text-xs font-bold mt-1">
                                        {q.anagramWord.length} ta harf · Ballar: ~{q.anagramWord.length * 100} (vaqt bo&apos;yicha)
                                    </p>
                                )}
                            </div>

                            {/* Time limit */}
                            <div className="space-y-1">
                                <label className="text-white/40 font-bold text-xs tracking-widest">VAQT CHEGARASI</label>
                                <div className="flex gap-2 flex-wrap">
                                    {[15, 20, 30, 45, 60].map(t => (
                                        <button key={t} onClick={() => upQ({ timeLimit: t })}
                                            className="px-5 py-2.5 rounded-xl font-black text-base transition-all"
                                            style={q.timeLimit === t
                                                ? { background: 'linear-gradient(135deg,#3730a3,#6366f1)', color: 'white', boxShadow: '0 4px 16px rgba(99,102,241,0.4)' }
                                                : { background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.4)' }}>
                                            {t}s
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="glass p-3 rounded-xl" style={{ border: '1px solid rgba(99,102,241,0.2)' }}>
                                <p className="text-white/50 text-xs font-bold">🔐 Harf ko&apos;makka har biri −200 ball jarima. Formula: so&apos;z_uzunligi × 100 × vaqt_ulushi − ko&apos;mak_jarima</p>
                            </div>
                        </div>
                    )}

                    {errors.length > 0 && (
                        <div className="glass p-4 rounded-2xl" style={{ border: '1px solid rgba(255,23,68,0.4)' }}>
                            {errors.map((e, i) => <p key={i} className="text-red-400 font-bold text-sm">⚠️ {e}</p>)}
                        </div>
                    )}
                </main>
            </div>
        </div>
    );
}
