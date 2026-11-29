import type { GameModule } from './types';
import { speedPoints } from './scoring';

/**
 * Klassik viktorina: ko'p tanlovli ('multiple') va To'g'ri/Noto'g'ri ('truefalse').
 * Variantlar xona yaratilganda aralashtiriladi (shuffleChoiceOptions); o'quvchi asl variant raqamini yuboradi.
 */
export const classicModule: GameModule<null, number> = {
    prepare: () => null,

    publicPayload: q => ({
        options: q.options,
        optionImages: q.optionImages || null,
    }),

    parse: (body, q) => {
        const i = body.optionIndex;
        return typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < q.options.length ? i : null;
    },

    grade: (q, _p, optionIndex, ctx) => {
        const fraction = q.correctOptions.includes(optionIndex) ? 1 : 0;
        return {
            fraction,
            points: speedPoints(fraction, ctx.elapsedMs, ctx.timeLimitMs, ctx.streakIfCorrect),
            bucket: String(optionIndex),
            review: {
                options: q.options,
                optionImages: q.optionImages || null,
                correctOptions: q.correctOptions,
                selectedOption: optionIndex,
                explanation: q.explanation || null,
            },
        };
    },

    reveal: q => ({
        options: q.options,
        optionImages: q.optionImages || null,
        correctOptions: q.correctOptions,
        explanation: q.explanation || null,
    }),
};
