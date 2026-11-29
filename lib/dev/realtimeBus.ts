/**
 * FAQAT lokal ishlab chiqish uchun: PUSHER_* kalitlari yo'q bo'lsa server eventlari shu xotiradagi shinaga
 * yoziladi, brauzer esa ularni /api/dev/realtime (SSE) orqali oladi. Production'da ishlatilmaydi.
 */
type Listener = (name: string, data: unknown) => void;

const listeners: Map<string, Set<Listener>> = ((globalThis as any).__zkDevBus ??= new Map());

export function devSubscribe(channel: string, fn: Listener): () => void {
    let set = listeners.get(channel);
    if (!set) { set = new Set(); listeners.set(channel, set); }
    set.add(fn);
    return () => { set!.delete(fn); if (set!.size === 0) listeners.delete(channel); };
}

export function devPublish(channel: string, name: string, data: unknown): void {
    // JSON orqali o'tkazamiz — Pusher'dagi kabi obyekt nusxa bo'lib boradi
    const copy = JSON.parse(JSON.stringify(data ?? null));
    listeners.get(channel)?.forEach(fn => { try { fn(name, copy); } catch { /* yopilgan oqim */ } });
}

/** Pusher server API'sining loyihada ishlatiladigan qismi */
export const devPusherServer = {
    async trigger(channels: string | string[], name: string, data: unknown) {
        for (const ch of Array.isArray(channels) ? channels : [channels]) devPublish(ch, name, data);
        return { status: 200 };
    },
    async triggerBatch(batch: { channel: string; name: string; data: unknown }[]) {
        for (const e of batch) devPublish(e.channel, e.name, e.data);
        return { status: 200 };
    },
};
