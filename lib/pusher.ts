import Pusher from 'pusher';
import { devPusherServer } from '@/lib/dev/realtimeBus';

/** Lokal ishlab chiqishda Pusher kalitlari bo'lmasa — xotiradagi shina (SSE). Production'da hech qachon. */
export const DEV_REALTIME = process.env.NODE_ENV !== 'production' && !process.env.PUSHER_APP_ID;

export const pusherServer: Pick<Pusher, 'trigger' | 'triggerBatch'> = DEV_REALTIME
    ? (devPusherServer as unknown as Pick<Pusher, 'trigger' | 'triggerBatch'>)
    : new Pusher({
        appId: process.env.PUSHER_APP_ID!,
        key: process.env.NEXT_PUBLIC_PUSHER_KEY!,
        secret: process.env.PUSHER_SECRET!,
        cluster: process.env.NEXT_PUBLIC_PUSHER_CLUSTER!,
        useTLS: true,
    });

export interface PusherEvent { channel: string; name: string; data: unknown }

/** Bir nechta eventni bitta so'rovda yuboradi (Pusher batch — 10 tadan). Ketma-ket trigger'dan ancha tez. */
export async function triggerAll(events: PusherEvent[]): Promise<void> {
    for (let i = 0; i < events.length; i += 10) {
        await pusherServer.triggerBatch(events.slice(i, i + 10) as any);
    }
}
