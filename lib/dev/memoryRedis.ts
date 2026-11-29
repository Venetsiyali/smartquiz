/**
 * FAQAT lokal ishlab chiqish uchun: UPSTASH_* kalitlari yo'q bo'lsa @upstash/redis o'rniga ishlatiladigan
 * xotiradagi Redis. Loyihada ishlatiladigan buyruqlargina bor (get/set/del/expire/hash/zadd/eval).
 * Upstash'dagi kabi qiymatlar JSON bo'lsa avtomatik o'qiladi. Production'da hech qachon ulanmaydi.
 */
type Entry = { v: string | Map<string, string> | Map<string, number>; exp: number | null };

const store: Map<string, Entry> = ((globalThis as any).__zkMemRedis ??= new Map());

const enc = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
const dec = (v: string | null | undefined) => {
    if (v === null || v === undefined) return null;
    try { return JSON.parse(v); } catch { return v; }
};

function live(key: string): Entry | undefined {
    const e = store.get(key);
    if (e && e.exp !== null && e.exp <= Date.now()) { store.delete(key); return undefined; }
    return e;
}

function rawGet(key: string): string | null {
    const e = live(key);
    return e && typeof e.v === 'string' ? e.v : null;
}

function rawSet(key: string, value: string, opts?: { ex?: number; px?: number; nx?: boolean }): boolean {
    if (opts?.nx && live(key)) return false;
    const ms = opts?.px ?? (opts?.ex !== undefined ? opts.ex * 1000 : undefined);
    store.set(key, { v: value, exp: ms !== undefined ? Date.now() + ms : null });
    return true;
}

function hash(key: string, create: boolean): Map<string, string> | null {
    const e = live(key);
    if (e && e.v instanceof Map) return e.v as Map<string, string>;
    if (!create) return null;
    const m = new Map<string, string>();
    store.set(key, { v: m, exp: null });
    return m;
}

export const memoryRedis = {
    async get<T = unknown>(key: string): Promise<T | null> { return dec(rawGet(key)) as T | null; },
    async set(key: string, value: unknown, opts?: { ex?: number; px?: number; nx?: boolean }) {
        return rawSet(key, enc(value), opts) ? 'OK' : null;
    },
    async del(...keys: string[]) { let n = 0; for (const k of keys) if (store.delete(k)) n++; return n; },
    async expire(key: string, seconds: number) {
        const e = live(key); if (!e) return 0;
        e.exp = Date.now() + seconds * 1000; return 1;
    },
    async hset(key: string, fields: Record<string, unknown>) {
        const m = hash(key, true)!; let n = 0;
        for (const [f, v] of Object.entries(fields)) { if (!m.has(f)) n++; m.set(f, enc(v)); }
        return n;
    },
    async hsetnx(key: string, field: string, value: unknown) {
        const m = hash(key, true)!; if (m.has(field)) return 0;
        m.set(field, enc(value)); return 1;
    },
    async hget<T = unknown>(key: string, field: string): Promise<T | null> { return dec(hash(key, false)?.get(field)) as T | null; },
    async hgetall<T = Record<string, unknown>>(key: string): Promise<T | null> {
        const m = hash(key, false); if (!m || m.size === 0) return null;
        return Object.fromEntries([...m].map(([k, v]) => [k, dec(v)])) as T;
    },
    async zadd(key: string, ...items: { score: number; member: string }[]) {
        const e = live(key);
        const m = (e?.v instanceof Map ? e.v : new Map()) as Map<string, number>;
        if (!e) store.set(key, { v: m, exp: null });
        for (const it of items) m.set(it.member, it.score);
        return items.length;
    },
    /** Faqat gameState.ts dagi qulf skriptlari (ACQUIRE / COMMIT / RELEASE) */
    async eval(script: string, keys: string[], args: string[]): Promise<unknown> {
        if (script.includes("'NX', 'PX'")) {
            if (!rawSet(keys[0], args[0], { nx: true, px: Number(args[1]) })) return null;
            return rawGet(keys[1]) ?? '';
        }
        if (script.includes("ARGV[2] ~= ''")) {
            if (rawGet(keys[0]) !== args[0]) return 0;
            if (args[1] !== '') rawSet(keys[1], args[1], { ex: Number(args[2]) });
            store.delete(keys[0]);
            return 1;
        }
        if (rawGet(keys[0]) === args[0]) { store.delete(keys[0]); return 1; }
        return 0;
    },
};
