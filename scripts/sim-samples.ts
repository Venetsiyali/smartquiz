/** Simulyator uchun namunaviy savollar (server formatida). */
export const SAMPLE_QUESTIONS: Record<string, any[]> = {
    classic: [
        { id: 'c1', type: 'multiple', text: 'Oʻzbekiston poytaxti?', options: ['Toshkent', 'Samarqand', 'Buxoro', 'Xiva'], correctOptions: [0], timeLimit: 20, explanation: 'Toshkent — poytaxt.' },
        { id: 'c2', type: 'multiple', text: '2 + 2 × 2 = ?', options: ['8', '6', '4', '10'], correctOptions: [1], timeLimit: 20 },
    ],
    truefalse: [
        { id: 't1', type: 'truefalse', text: 'Suv 100 °C da qaynaydi (dengiz sathida).', options: ['Toʻgʻri', 'Notoʻgʻri'], correctOptions: [0], timeLimit: 15 },
    ],
    order: [
        { id: 'o1', type: 'order', text: 'Dasturlash bosqichlarini tartiblang', options: ['Masalani tahlil qilish', 'Algoritm tuzish', 'Kod yozish', 'Sinash'], correctOptions: [0, 1, 2, 3], timeLimit: 30, explanation: 'Avval tahlil, keyin algoritm.' },
        { id: 'o2', type: 'order', text: 'Sonlarni oʻsish tartibida joylang', options: ['1', '3', '7', '12', '20'], correctOptions: [0, 1, 2, 3, 4], timeLimit: 30 },
    ],
    match: [
        { id: 'm1', type: 'match', text: 'Atamalarni taʼriflari bilan moslang', options: [], correctOptions: [],
          pairs: [
            { term: 'CPU', definition: 'Markaziy protsessor' },
            { term: 'RAM', definition: 'Tezkor xotira' },
            { term: 'SSD', definition: 'Qattiq holatdagi disk' },
            { term: 'GPU', definition: 'Grafik protsessor' },
          ], timeLimit: 45 },
    ],
    blitz: [
        { id: 'b1', type: 'blitz', text: 'Yer Quyosh atrofida aylanadi.', options: ["TO'G'RI", "NOTO'G'RI"], correctOptions: [0], timeLimit: 5 },
        { id: 'b2', type: 'blitz', text: 'Oy — sayyora.', options: ["TO'G'RI", "NOTO'G'RI"], correctOptions: [1], timeLimit: 5 },
        { id: 'b3', type: 'blitz', text: 'Suvning formulasi H2O.', options: ["TO'G'RI", "NOTO'G'RI"], correctOptions: [0], timeLimit: 5 },
    ],
    anagram: [
        { id: 'a1', type: 'anagram', text: 'Masalani yechish uchun qadamlar ketma-ketligi', options: ['ALGORITM'], correctOptions: [], timeLimit: 40 },
        { id: 'a2', type: 'anagram', text: 'Mamlakatimiz nomi', options: ['OʻZBEKISTON'], correctOptions: [], timeLimit: 40 },
    ],
};
