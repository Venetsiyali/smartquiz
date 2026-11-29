import type { GameModule } from './types';
import { classicModule } from './classic';
import { orderModule } from './order';

/**
 * O'yin turi → modul. Bu yerda yo'q turlar hali eski (legacy) yo'l bilan ishlaydi —
 * har bir o'yin qayta qurilgach shu ro'yxatga qo'shiladi.
 */
const MODULES: Record<string, GameModule<any, any>> = {
    multiple: classicModule,
    truefalse: classicModule,
    order: orderModule,
};

export function getModule(type: string | undefined): GameModule<any, any> | null {
    return MODULES[type || 'multiple'] ?? null;
}
