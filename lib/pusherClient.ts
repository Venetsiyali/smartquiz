'use client';

import PusherClient from 'pusher-js';

let pusherInstance: PusherClient | null = null;

// Lokal ishlab chiqishda Pusher kaliti bo'lmasa — /api/dev/realtime (SSE) orqali ishlovchi o'rinbosar
const DEV_REALTIME = process.env.NODE_ENV !== 'production' && !process.env.NEXT_PUBLIC_PUSHER_KEY;

type Handler = (data: any) => void;

class DevChannel {
    private handlers = new Map<string, Set<Handler>>();
    private es: EventSource;
    constructor(readonly name: string, private onOpen: () => void) {
        this.es = new EventSource(`/api/dev/realtime?channel=${encodeURIComponent(name)}`);
        this.es.onopen = () => { this.emit('pusher:subscription_succeeded', {}); this.onOpen(); };
        this.es.onmessage = e => {
            try { const { name: ev, data } = JSON.parse(e.data); this.emit(ev, data); } catch { /* buzuq xabar */ }
        };
    }
    emit(event: string, data: unknown) { this.handlers.get(event)?.forEach(h => h(data)); }
    bind(event: string, h: Handler) {
        if (!this.handlers.has(event)) this.handlers.set(event, new Set());
        this.handlers.get(event)!.add(h);
        return this;
    }
    unbind(event?: string, h?: Handler) {
        if (!event) this.handlers.clear();
        else if (!h) this.handlers.delete(event);
        else this.handlers.get(event)?.delete(h);
        return this;
    }
    unbind_all() { this.handlers.clear(); return this; }
    close() { this.es.close(); }
}

class DevPusher {
    private channels = new Map<string, DevChannel>();
    private connHandlers = new Map<string, Set<Handler>>();
    connection = {
        state: 'connected',
        bind: (event: string, h: Handler) => {
            if (!this.connHandlers.has(event)) this.connHandlers.set(event, new Set());
            this.connHandlers.get(event)!.add(h);
        },
        unbind: (event: string, h?: Handler) => {
            if (!h) this.connHandlers.delete(event); else this.connHandlers.get(event)?.delete(h);
        },
    };
    subscribe(name: string) {
        let ch = this.channels.get(name);
        if (!ch) {
            ch = new DevChannel(name, () => this.connHandlers.get('connected')?.forEach(h => h({})));
            this.channels.set(name, ch);
        }
        return ch;
    }
    unsubscribe(name: string) { this.channels.get(name)?.close(); this.channels.delete(name); }
    channel(name: string) { return this.channels.get(name); }
}

export function getPusherClient(): PusherClient {
    if (!pusherInstance) {
        pusherInstance = DEV_REALTIME
            ? (new DevPusher() as unknown as PusherClient)
            : new PusherClient(
                process.env.NEXT_PUBLIC_PUSHER_KEY!,
                {
                    cluster: process.env.NEXT_PUBLIC_PUSHER_CLUSTER!,
                    forceTLS: true,
                    // Telefon uxlab qolsa yoki Wi-Fi uzilsa, o'lik ulanishni ~2 daqiqa emas, ~30 soniyada aniqlab qayta ulanadi
                    activityTimeout: 20_000,
                    pongTimeout: 10_000,
                }
            );
    }
    return pusherInstance;
}
