'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslations } from 'next-intl';

export interface OrderItem { id: string; text: string; imageUrl?: string | null }

interface Props {
    items: OrderItem[];
    disabled?: boolean;
    /** placed — zanjirga o'quvchi o'zi qo'ygan bloklar soni (qolganlari ball olmaydi) */
    onSubmit: (ids: string[], placed: number) => void;
    /** Vaqt tugashiga yaqin chaqiriladi: chala zanjir + qolgan bloklar yuboriladi (qisman ball) */
    registerTimeout?: (fn: () => void) => void;
}

/**
 * Mantiqiy zanjir — o'quvchi ekrani.
 * Pastdagi bloklarni bosib, zanjirga navbat bilan qo'yadi; zanjirdagi blokni bosib qaytaradi; ▲▼ bilan suradi.
 * Sudrab tashlash yo'q — kichik telefonda ham, bir qo'l bilan ham qulay.
 */
export default function OrderPlayer({ items, disabled, onSubmit, registerTimeout }: Props) {
    const t = useTranslations('GameSession');
    const [chain, setChain] = useState<string[]>([]);
    const [sent, setSent] = useState(false);
    const byId = useMemo(() => new Map(items.map(i => [i.id, i])), [items]);
    const pool = items.filter(i => !chain.includes(i.id));
    const locked = disabled || sent;

    // Yangi savol — zanjir bo'shatiladi
    const itemsKey = items.map(i => i.id).join(',');
    useEffect(() => { setChain([]); setSent(false); }, [itemsKey]);

    const stateRef = useRef({ chain, items, sent });
    stateRef.current = { chain, items, sent };
    // Har renderda qayta ro'yxatdan o'tadi — sahifa ref'ni tozalab qo'ysa ham yo'qolmasin
    useEffect(() => {
        registerTimeout?.(() => {
            const s = stateRef.current;
            if (s.sent) return;
            const rest = s.items.map(i => i.id).filter(id => !s.chain.includes(id));
            setSent(true);
            onSubmit([...s.chain, ...rest], s.chain.length);
        });
    });

    const vib = (ms: number) => { try { navigator.vibrate?.(ms); } catch { /* yo'q */ } };
    const place = (id: string) => { if (locked) return; vib(15); setChain(c => [...c, id]); };
    const unplace = (id: string) => { if (locked) return; vib(10); setChain(c => c.filter(x => x !== id)); };
    const move = (pos: number, dir: -1 | 1) => {
        if (locked) return;
        setChain(c => {
            const j = pos + dir;
            if (j < 0 || j >= c.length) return c;
            const n = [...c];
            [n[pos], n[j]] = [n[j], n[pos]];
            return n;
        });
    };
    const submit = () => {
        if (locked || chain.length !== items.length) return;
        vib(40);
        setSent(true);
        onSubmit(chain, chain.length);
    };

    const full = chain.length === items.length;

    return (
        <div className="w-full max-w-md mx-auto flex flex-col gap-3">
            {/* Zanjir */}
            <div>
                <p className="text-white/50 font-black text-[11px] tracking-widest mb-1.5">🔗 {t('orderChain').toUpperCase()}</p>
                <div className="rounded-2xl p-2 space-y-1.5 min-h-[64px]"
                    style={{ background: 'rgba(255,214,0,0.05)', border: '1.5px dashed rgba(255,214,0,0.3)' }}>
                    {chain.length === 0 && (
                        <p className="text-white/35 text-sm font-bold text-center py-3">👇 {t('orderEmpty')}</p>
                    )}
                    <AnimatePresence initial={false}>
                        {chain.map((id, pos) => {
                            const it = byId.get(id);
                            if (!it) return null;
                            return (
                                <motion.div key={id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.15 }}
                                    className="flex items-stretch gap-1.5">
                                    <span className="w-8 shrink-0 rounded-xl flex items-center justify-center font-black text-sm"
                                        style={{ background: '#FFD600', color: '#1a1400' }}>{pos + 1}</span>
                                    <button type="button" onClick={() => unplace(id)} disabled={locked}
                                        className="flex-1 min-w-0 flex items-center gap-2 text-left px-3 py-2.5 rounded-xl font-bold text-sm text-white active:scale-[0.98] transition-transform"
                                        style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.15)' }}>
                                        {it.imageUrl && (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img src={it.imageUrl} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0" />
                                        )}
                                        <span className="break-words leading-snug">{it.text}</span>
                                    </button>
                                    <div className="flex flex-col gap-1 shrink-0">
                                        <button type="button" aria-label="▲" onClick={() => move(pos, -1)} disabled={locked || pos === 0}
                                            className="w-9 flex-1 rounded-lg text-xs font-black text-white/80 disabled:opacity-20"
                                            style={{ background: 'rgba(255,255,255,0.08)' }}>▲</button>
                                        <button type="button" aria-label="▼" onClick={() => move(pos, 1)} disabled={locked || pos === chain.length - 1}
                                            className="w-9 flex-1 rounded-lg text-xs font-black text-white/80 disabled:opacity-20"
                                            style={{ background: 'rgba(255,255,255,0.08)' }}>▼</button>
                                    </div>
                                </motion.div>
                            );
                        })}
                    </AnimatePresence>
                </div>
                {chain.length > 0 && !locked && (
                    <p className="text-white/30 text-[11px] font-bold text-center mt-1">{t('orderTapBack')}</p>
                )}
            </div>

            {/* Qolgan bloklar */}
            {pool.length > 0 && (
                <div>
                    <p className="text-white/50 font-black text-[11px] tracking-widest mb-1.5">
                        🧩 {t('orderPool').toUpperCase()} · {t('orderLeft', { n: pool.length })}
                    </p>
                    <div className="flex flex-wrap gap-2">
                        {pool.map(it => (
                            <motion.button key={it.id} type="button" layout onClick={() => place(it.id)} disabled={locked}
                                whileTap={{ scale: 0.95 }}
                                className="flex items-center gap-2 px-3.5 py-3 rounded-xl font-bold text-sm text-white text-left max-w-full"
                                style={{ background: 'linear-gradient(135deg, rgba(0,86,179,0.55), rgba(0,86,179,0.3))', border: '1px solid rgba(100,170,255,0.35)' }}>
                                {it.imageUrl && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={it.imageUrl} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0" />
                                )}
                                <span className="break-words leading-snug">{it.text}</span>
                            </motion.button>
                        ))}
                    </div>
                </div>
            )}

            {/* Boshqaruv */}
            {!sent ? (
                <div className="flex gap-2 pt-1">
                    <button type="button" onClick={() => setChain([])} disabled={locked || chain.length === 0}
                        className="px-4 py-3.5 rounded-2xl font-black text-sm text-white/70 disabled:opacity-30"
                        style={{ background: 'rgba(255,255,255,0.08)' }}>↺ {t('orderClear')}</button>
                    <button type="button" onClick={submit} disabled={locked || !full}
                        className="flex-1 py-3.5 rounded-2xl font-black text-base transition-all disabled:opacity-35"
                        style={{ background: full ? 'linear-gradient(135deg, #00E676, #00a152)' : 'rgba(255,255,255,0.1)', color: full ? '#00210d' : 'white' }}>
                        {full ? `✅ ${t('orderSubmit')}` : t('orderLeft', { n: pool.length })}
                    </button>
                </div>
            ) : (
                <p className="text-center text-white/40 font-bold text-xs mt-1 animate-pulse">{t('waiting')}</p>
            )}
        </div>
    );
}

/** Natija ekrani: o'quvchi tartibi (joyida turganlar yashil) va to'g'ri tartib */
export function OrderReview({ mine, correctItems }: {
    mine?: { text: string; imageUrl?: string | null; ok: boolean }[];
    correctItems?: { text: string; imageUrl?: string | null }[];
}) {
    const t = useTranslations('GameSession');
    return (
        <div className="space-y-3 text-left">
            {mine && mine.length > 0 && (
                <div>
                    <p className="text-white/50 font-black text-[11px] tracking-widest mb-1.5">{t('orderYours')}</p>
                    <div className="space-y-1">
                        {mine.map((m, i) => (
                            <div key={i} className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold"
                                style={{
                                    background: m.ok ? 'rgba(0,230,118,0.12)' : 'rgba(255,23,68,0.12)',
                                    border: `1.5px solid ${m.ok ? 'rgba(0,230,118,0.6)' : 'rgba(255,23,68,0.6)'}`,
                                    color: m.ok ? '#7dffb6' : '#ff8a9e',
                                }}>
                                <span className="w-5 text-center font-black">{i + 1}</span>
                                <span className="flex-1 break-words">{m.text}</span>
                                <span>{m.ok ? '✓' : '↕'}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
            {correctItems && correctItems.length > 0 && (
                <div>
                    <p className="text-white/50 font-black text-[11px] tracking-widest mb-1.5">{t('orderRight')}</p>
                    <div className="space-y-1">
                        {correctItems.map((c, i) => (
                            <div key={i} className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-white/85"
                                style={{ background: 'rgba(255,255,255,0.06)' }}>
                                <span className="w-5 text-center font-black text-yellow-300">{i + 1}</span>
                                <span className="flex-1 break-words">{c.text}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
