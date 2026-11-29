import { devSubscribe } from '@/lib/dev/realtimeBus';
import { DEV_REALTIME } from '@/lib/pusher';

export const dynamic = 'force-dynamic';

/** Lokal ishlab chiqish: Pusher o'rniga bitta kanal uchun SSE oqimi. Production'da 404. */
export async function GET(req: Request) {
    if (!DEV_REALTIME) return new Response('Not found', { status: 404 });
    const channel = new URL(req.url).searchParams.get('channel');
    if (!channel) return new Response('channel kerak', { status: 400 });

    const encoder = new TextEncoder();
    let cleanup = () => {};
    const stream = new ReadableStream({
        start(controller) {
            const send = (name: string, data: unknown) =>
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ name, data })}\n\n`));
            const unsubscribe = devSubscribe(channel, send);
            const ping = setInterval(() => controller.enqueue(encoder.encode(': ping\n\n')), 15_000);
            cleanup = () => { unsubscribe(); clearInterval(ping); };
            req.signal.addEventListener('abort', () => { cleanup(); try { controller.close(); } catch { /* yopilgan */ } });
            controller.enqueue(encoder.encode(': ok\n\n'));
        },
        cancel() { cleanup(); },
    });

    return new Response(stream, {
        headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' },
    });
}
