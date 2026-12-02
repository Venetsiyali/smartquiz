/**
 * Mavjud RTI amaliy topshiriqlarining savollarini yangi fayllar bilan almashtirish (kod/havola/QR o'zgarmaydi).
 *
 *   npx tsx scripts/update-amaliy.ts --dir <arxiv papkasi> [--only 1] [--dry] [--backup backup.json] [--out report.json]
 *
 * - <dir>/testlar_amaliy_yangi/<N>-amaliy.txt o'qiladi, kod <dir>/links_amaliy.csv dagi havoladan olinadi.
 * - Har fayl saytning o'z parseri va mustaqil o'quvchi bilan solishtiriladi + kalitlar/javoblar_kaliti_amaliy.csv.
 * - Yangilanadi: questions, title, description (yangi alifbo), timePerQuestion = 60. Kod, id, sozlamalar, urinishlar — tegilmaydi.
 * - Yozishdan oldin eski holat --backup fayliga saqlanadi (qaytarish uchun).
 * - Bitta testda ham xato bo'lsa — hech biri yozilmaydi.
 * - --dry: bazaga hech narsa yozilmaydi.
 */
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { parseTextFormat } from '@/lib/questionBank/importParser';
import { CreateAssignmentSchema, publicUrl, type AssignmentQuestion } from '@/lib/assignments';
import { prisma } from '@/lib/prisma';

const arg = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 ? process.argv[i + 1] : undefined;
};
const DIR = arg('dir');
const ONLY = arg('only');
const OUT = arg('out');
const BACKUP = arg('backup');
const DRY = process.argv.includes('--dry');
if (!DIR) throw new Error('--dir kerak');
if (!DRY && !BACKUP) throw new Error('--backup kerak (eski savollar shu faylga saqlanadi)');

function readCsv(path: string): Record<string, string>[] {
    const text = readFileSync(path, 'utf8').replace(/^﻿/, '');
    const rows: string[][] = [];
    let row: string[] = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (q) {
            if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
            else if (c === '"') q = false;
            else cell += c;
        } else if (c === '"') q = true;
        else if (c === ',') { row.push(cell); cell = ''; }
        else if (c === '\n' || c === '\r') {
            if (c === '\r' && text[i + 1] === '\n') i++;
            row.push(cell); rows.push(row); row = []; cell = '';
        } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    const [head, ...body] = rows.filter(r => r.some(x => x !== ''));
    return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

/** Mustaqil o'quvchi: 7 qatorli bloklar (savol, A–D, Javob, Izoh) */
function readRaw(path: string): AssignmentQuestion[] {
    const blocks = readFileSync(path, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim().split(/\n\s*\n/);
    return blocks.map((b, bi) => {
        const l = b.split('\n');
        if (l.length !== 7) throw new Error(`${path}: ${bi + 1}-blok ${l.length} qator`);
        const num = l[0].match(/^(\d+)\.\s*/);
        if (!num || Number(num[1]) !== bi + 1) throw new Error(`${path}: ${bi + 1}-blok raqami notoʻgʻri`);
        const text = l[0].slice(num[0].length);
        const options = l.slice(1, 5).map((x, k) => {
            if (!x.startsWith(`${'ABCD'[k]}) `)) throw new Error(`${path}: ${bi + 1}-savol variant ${'ABCD'[k]}`);
            return x.slice(3);
        });
        const ans = l[5].match(/^Javob: ([ABCD])$/);
        const exp = l[6].match(/^Izoh: (.*)$/);
        if (!ans || !exp) throw new Error(`${path}: ${bi + 1}-savol Javob/Izoh`);
        return { text, options, correctIndex: 'ABCD'.indexOf(ans[1]), explanation: exp[1] };
    });
}

/** Eski lotin → yangi alifbo (ö, ğ, ş, ç) — yangi fayllardagi imlo bilan bir xil qoida */
function toNewAlphabet(s: string): string {
    return s
        .replace(/Oʻ/g, 'Ö').replace(/oʻ/g, 'ö')
        .replace(/Gʻ/g, 'Ğ').replace(/gʻ/g, 'ğ')
        .replace(/SH/g, 'Ş').replace(/Sh/g, 'Ş').replace(/sh/g, 'ş')
        .replace(/CH/g, 'Ç').replace(/Ch/g, 'Ç').replace(/ch/g, 'ç');
}

(async () => {
    const links = readCsv(join(DIR, 'links_amaliy.csv'));
    const key = readCsv(join(DIR, 'kalitlar', 'javoblar_kaliti_amaliy.csv'));
    const report: Record<string, unknown>[] = [];
    const plan: { id: string; code: string; data: ReturnType<typeof CreateAssignmentSchema.parse> }[] = [];
    const backup: unknown[] = [];
    let failed = false;

    for (const link of links) {
        const n = link.amaliy;
        if (ONLY && n !== ONLY) continue;
        const code = link.zukkoo_url.match(/\/v\/([A-Z0-9]+)$/)?.[1];
        const file = join(DIR, 'testlar_amaliy_yangi', `${n}-amaliy.txt`);
        const problems: string[] = [];
        if (!code) problems.push(`havoladan kod olinmadi: ${link.zukkoo_url}`);

        const raw = readRaw(file);
        const parsed = parseTextFormat(readFileSync(file, 'utf8'), { subject: 'Umumiy bilim', lenientSubject: true });
        if (parsed.errors.length) problems.push(`parser xatolari: ${JSON.stringify(parsed.errors)}`);
        const questions: AssignmentQuestion[] = parsed.questions.map(q => ({
            text: q.text, options: q.options, correctIndex: q.correctIndex, explanation: q.explanation ?? '',
        }));
        const k = key.filter(r => r.amaliy === n).sort((a, b) => Number(a.savol) - Number(b.savol));
        if (questions.length !== 30) problems.push(`savollar soni ${questions.length}`);
        if (raw.length !== questions.length) problems.push(`mustaqil oʻquvchi ${raw.length} ta savol topdi`);
        if (k.length !== 30) problems.push(`kalitda ${k.length} qator`);
        questions.forEach((q, i) => {
            const r = raw[i];
            if (!r) return;
            if (q.text !== r.text) problems.push(`${i + 1}: savol matni farq qiladi`);
            q.options.forEach((o, j) => { if (o !== r.options[j]) problems.push(`${i + 1}: ${'ABCD'[j]} varianti farq qiladi`); });
            if (new Set(q.options).size !== 4) problems.push(`${i + 1}: variantlar takrorlangan`);
            if (q.explanation !== r.explanation) problems.push(`${i + 1}: izoh farq qiladi`);
            if (q.correctIndex !== r.correctIndex) problems.push(`${i + 1}: javob faylga mos emas`);
            if (Number(k[i]?.savol) !== i + 1 || 'ABCD'[q.correctIndex] !== k[i]?.javob) problems.push(`${i + 1}: javob ${'ABCD'[q.correctIndex]}, kalitda ${k[i]?.javob}`);
            if (!q.explanation) problems.push(`${i + 1}: izoh boʻsh`);
        });

        const existing = code ? await prisma.assignment.findUnique({
            where: { code },
            select: { id: true, code: true, title: true, description: true, questions: true, timePerQuestion: true, maxAttempts: true, shuffle: true, showAnswers: true, status: true, opensAt: true, closesAt: true, updatedAt: true, _count: { select: { attempts: true } } },
        }) : null;
        if (code && !existing) problems.push(`bazada ${code} kodli topshiriq yoʻq`);

        const title = toNewAlphabet(`RTI ${n}-amaliy mashgʻulot – ${link.mavzu}`);
        const description = toNewAlphabet(`„Raqamli texnologiya va innovatsiyalar“ fani · ${n}-amaliy mashgʻulot boʻyicha test`);
        let data;
        try {
            data = existing && CreateAssignmentSchema.parse({
                title, description, questions, timePerQuestion: 60,
                // qolgan sozlamalar avvalgidek qoladi
                maxAttempts: existing.maxAttempts, shuffle: existing.shuffle, showAnswers: existing.showAnswers,
                opensAt: existing.opensAt, closesAt: existing.closesAt,
            });
        } catch (e) { problems.push(`sxema: ${(e as Error).message.slice(0, 300)}`); }

        const inProgress = existing ? await prisma.assignmentAttempt.count({ where: { assignmentId: existing.id, submittedAt: null } }) : 0;
        const oldQ = (existing?.questions ?? []) as AssignmentQuestion[];
        report.push({
            amaliy: n, code, url: code && publicUrl(code),
            oldTitle: existing?.title, newTitle: title,
            oldQuestions: oldQ.length, newQuestions: questions.length,
            changedQuestions: questions.filter((q, i) => JSON.stringify(q) !== JSON.stringify(oldQ[i])).length,
            oldTime: existing?.timePerQuestion, newTime: 60,
            attempts: existing?._count.attempts ?? 0, inProgress,
            answers: questions.map(q => 'ABCD'[q.correctIndex]).join(''),
            check: problems.length ? problems : 'OK',
        });
        if (problems.length || !existing || !data) { failed = true; continue; }
        backup.push({ amaliy: n, ...existing });
        plan.push({ id: existing.id, code: existing.code, data });
    }

    if (failed) {
        console.log(JSON.stringify(report, null, 1));
        console.error('XATO bor — hech narsa yozilmadi.');
    } else if (DRY) {
        console.log(JSON.stringify(report, null, 1));
        console.log(`dry-run: ${plan.length} ta test tayyor, bazaga yozilmadi.`);
    } else {
        writeFileSync(BACKUP!, JSON.stringify(backup, null, 1));
        await prisma.$transaction(plan.map(p => prisma.assignment.update({
            where: { id: p.id },
            data: {
                title: p.data.title, description: p.data.description,
                questions: p.data.questions, timePerQuestion: p.data.timePerQuestion,
            },
        })));
        // Yozilganini qayta o'qib tekshirish
        for (const p of plan) {
            const a = await prisma.assignment.findUnique({ where: { id: p.id }, select: { code: true, title: true, questions: true, timePerQuestion: true } });
            // jsonb kalitlar tartibini o'zgartiradi — maydonlarni alohida solishtiramiz
            const stored = (a?.questions ?? []) as AssignmentQuestion[];
            const same = stored.length === p.data.questions.length && p.data.questions.every((q, i) => {
                const s = stored[i];
                return s.text === q.text && s.correctIndex === q.correctIndex && s.explanation === q.explanation
                    && s.options.length === 4 && s.options.every((o, j) => o === q.options[j]);
            });
            const ok = a && a.code === p.code && a.timePerQuestion === 60 && same;
            const r = report.find(x => x.code === p.code)!;
            r.status = ok ? 'yangilandi' : 'XATO: qayta oʻqishda mos kelmadi';
        }
        console.log(JSON.stringify(report, null, 1));
    }
    if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 1));
    await prisma.$disconnect();
    if (failed) process.exit(1);
})().catch(async e => { console.error('XATO:', e.message); await prisma.$disconnect(); process.exit(1); });
