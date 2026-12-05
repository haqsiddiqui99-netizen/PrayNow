import type { TranslationKey } from '@/src/i18n/translations'

export type DhikrId = 'subhanallah' | 'alhamdulillah' | 'allahuakbar' | 'tahlil' | 'istighfar' | 'salawat'

export type Dhikr = {
  id: DhikrId
  arabic: string
  target: number
  name: TranslationKey
  meaning: TranslationKey
}

/** The first three run in order after each salah (Sahih Muslim 597). */
export const AFTER_SALAH: DhikrId[] = ['subhanallah', 'alhamdulillah', 'allahuakbar']

export const DHIKR: Dhikr[] = [
  { id: 'subhanallah', arabic: 'سُبْحَانَ اللَّهِ', target: 33, name: 'dhikr.subhanallah', meaning: 'dhikr.subhanallahMeaning' },
  { id: 'alhamdulillah', arabic: 'الْحَمْدُ لِلَّهِ', target: 33, name: 'dhikr.alhamdulillah', meaning: 'dhikr.alhamdulillahMeaning' },
  { id: 'allahuakbar', arabic: 'اللَّهُ أَكْبَرُ', target: 34, name: 'dhikr.allahuakbar', meaning: 'dhikr.allahuakbarMeaning' },
  { id: 'tahlil', arabic: 'لَا إِلَهَ إِلَّا اللَّهُ', target: 100, name: 'dhikr.tahlil', meaning: 'dhikr.tahlilMeaning' },
  { id: 'istighfar', arabic: 'أَسْتَغْفِرُ اللَّهَ', target: 100, name: 'dhikr.istighfar', meaning: 'dhikr.istighfarMeaning' },
  { id: 'salawat', arabic: 'اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ', target: 100, name: 'dhikr.salawat', meaning: 'dhikr.salawatMeaning' },
]

export type DuaCategory = 'daily' | 'occasions' | 'mosque' | 'ramadan' | 'quran'

export type DuaSource = { book: 'bukhari' | 'muslim' | 'abudawud' | 'tirmidhi' | 'quran'; ref: string }

export type Dua = {
  id: string
  category: DuaCategory
  arabic: string
  transliteration: string
  title: TranslationKey
  meaning: TranslationKey
  source: DuaSource
  /** Extra words people type when searching, in English, Roman Hindi/Urdu, Hindi and Urdu. */
  keywords: string[]
}

export const DUA_CATEGORIES: { id: DuaCategory; label: TranslationKey }[] = [
  { id: 'daily', label: 'duas.catDaily' },
  { id: 'occasions', label: 'duas.catOccasions' },
  { id: 'mosque', label: 'duas.catMosque' },
  { id: 'ramadan', label: 'duas.catRamadan' },
  { id: 'quran', label: 'duas.catQuran' },
]

export const DUAS: Dua[] = [
  {
    id: 'wake',
    category: 'daily',
    arabic: 'الْحَمْدُ لِلَّهِ الَّذِي أَحْيَانَا بَعْدَ مَا أَمَاتَنَا وَإِلَيْهِ النُّشُورُ',
    transliteration: "Alhamdu lillahil-ladhi ahyana ba'da ma amatana wa ilayhin-nushur",
    title: 'dua.wake',
    meaning: 'dua.wakeMeaning',
    source: { book: 'bukhari', ref: '6312' },
    keywords: ['wake up', 'waking', 'woke', 'morning', 'get up', 'jagna', 'jagne', 'uthna', 'subah', 'neend', 'जागना', 'उठना', 'सुबह', 'جاگنا', 'اٹھنا', 'صبح', 'استيقاظ'],
  },
  {
    id: 'sleep',
    category: 'daily',
    arabic: 'بِاسْمِكَ اللَّهُمَّ أَمُوتُ وَأَحْيَا',
    transliteration: 'Bismika Allahumma amutu wa ahya',
    title: 'dua.sleep',
    meaning: 'dua.sleepMeaning',
    source: { book: 'bukhari', ref: '6324' },
    keywords: ['sleep', 'sleeping', 'bed', 'bedtime', 'night', 'sona', 'sone', 'neend', 'raat', 'सोना', 'सोने', 'नींद', 'रात', 'سونا', 'سونے', 'نیند', 'رات', 'نوم'],
  },
  {
    id: 'eatStart',
    category: 'daily',
    arabic: 'بِسْمِ اللَّهِ',
    transliteration: 'Bismillah',
    title: 'dua.eatStart',
    meaning: 'dua.eatStartMeaning',
    source: { book: 'abudawud', ref: '3767' },
    keywords: ['eat', 'eating', 'food', 'meal', 'breakfast', 'lunch', 'dinner', 'khana', 'khane', 'bismillah', 'खाना', 'खाने', 'کھانا', 'کھانے', 'طعام', 'أكل'],
  },
  {
    id: 'eatEnd',
    category: 'daily',
    arabic: 'الْحَمْدُ لِلَّهِ الَّذِي أَطْعَمَنِي هَذَا وَرَزَقَنِيهِ مِنْ غَيْرِ حَوْلٍ مِنِّي وَلَا قُوَّةٍ',
    transliteration: "Alhamdu lillahil-ladhi at'amani hadha wa razaqanihi min ghayri hawlin minni wa la quwwah",
    title: 'dua.eatEnd',
    meaning: 'dua.eatEndMeaning',
    source: { book: 'tirmidhi', ref: '3458' },
    keywords: ['eat', 'eating', 'ate', 'food', 'meal', 'finished', 'khana', 'khane', 'खाना', 'खाने', 'کھانا', 'کھانے', 'طعام', 'أكل'],
  },
  {
    id: 'leaveHome',
    category: 'daily',
    arabic: 'بِسْمِ اللَّهِ تَوَكَّلْتُ عَلَى اللَّهِ وَلَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ',
    transliteration: "Bismillahi tawakkaltu 'alallah, wa la hawla wa la quwwata illa billah",
    title: 'dua.leaveHome',
    meaning: 'dua.leaveHomeMeaning',
    source: { book: 'abudawud', ref: '5095' },
    keywords: ['leave', 'leaving', 'home', 'house', 'going out', 'outside', 'work', 'office', 'school', 'ghar', 'nikalna', 'nikalte', 'bahar', 'घर', 'निकलना', 'निकलते', 'बाहर', 'گھر', 'نکلنا', 'نکلتے', 'باہر', 'بيت', 'خروج'],
  },
  {
    id: 'wudu',
    category: 'mosque',
    arabic: 'أَشْهَدُ أَنْ لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ وَأَشْهَدُ أَنَّ مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ',
    transliteration: "Ash-hadu an la ilaha illallahu wahdahu la sharika lah, wa ash-hadu anna Muhammadan 'abduhu wa rasuluh",
    title: 'dua.wudu',
    meaning: 'dua.wuduMeaning',
    source: { book: 'muslim', ref: '234' },
    keywords: ['wudu', 'wuzu', 'wazu', 'wudhu', 'ablution', 'shahada', 'वुज़ू', 'वजू', 'وضو', 'وضوء'],
  },
  {
    id: 'enterMosque',
    category: 'mosque',
    arabic: 'اللَّهُمَّ افْتَحْ لِي أَبْوَابَ رَحْمَتِكَ',
    transliteration: 'Allahumma-ftah li abwaba rahmatik',
    title: 'dua.enterMosque',
    meaning: 'dua.enterMosqueMeaning',
    source: { book: 'muslim', ref: '713' },
    keywords: ['enter', 'entering', 'mosque', 'masjid', 'going in', 'namaz', 'salah', 'prayer', 'dakhil', 'मस्जिद', 'दाख़िल', 'नमाज़', 'مسجد', 'داخل', 'نماز', 'دخول'],
  },
  {
    id: 'leaveMosque',
    category: 'mosque',
    arabic: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ مِنْ فَضْلِكَ',
    transliteration: "Allahumma inni as'aluka min fadlik",
    title: 'dua.leaveMosque',
    meaning: 'dua.leaveMosqueMeaning',
    source: { book: 'muslim', ref: '713' },
    keywords: ['leave', 'leaving', 'exit', 'mosque', 'masjid', 'namaz', 'salah', 'prayer', 'nikalna', 'nikalte', 'मस्जिद', 'निकलना', 'निकलते', 'نماز', 'مسجد', 'نکلنا', 'نکلتے', 'خروج'],
  },
  {
    id: 'iftar',
    category: 'ramadan',
    arabic: 'ذَهَبَ الظَّمَأُ وَابْتَلَّتِ الْعُرُوقُ وَثَبَتَ الْأَجْرُ إِنْ شَاءَ اللَّهُ',
    transliteration: "Dhahabaz-zama'u wabtallatil-'uruqu wa thabatal-ajru in sha Allah",
    title: 'dua.iftar',
    meaning: 'dua.iftarMeaning',
    source: { book: 'abudawud', ref: '2357' },
    keywords: ['iftar', 'iftaar', 'fast', 'fasting', 'roza', 'roze', 'rozah', 'sawm', 'ramadan', 'ramzan', 'breaking fast', 'इफ़्तार', 'इफ्तार', 'रोज़ा', 'रोजा', 'रमज़ान', 'افطار', 'روزہ', 'رمضان', 'صوم', 'إفطار'],
  },
  {
    id: 'qadr',
    category: 'ramadan',
    arabic: 'اللَّهُمَّ إِنَّكَ عَفُوٌّ تُحِبُّ الْعَفْوَ فَاعْفُ عَنِّي',
    transliteration: "Allahumma innaka 'afuwwun tuhibbul-'afwa fa'fu 'anni",
    title: 'dua.qadr',
    meaning: 'dua.qadrMeaning',
    source: { book: 'tirmidhi', ref: '3513' },
    keywords: ['qadr', 'laylatul qadr', 'shab e qadr', 'shab-e-qadr', 'last ten nights', 'forgiveness', 'pardon', 'maafi', 'ramadan', 'ramzan', 'क़द्र', 'कद्र', 'शबे क़द्र', 'माफ़ी', 'معافی', 'شب قدر', 'القدر', 'عفو'],
  },
  {
    id: 'parents',
    category: 'quran',
    arabic: 'رَبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا',
    transliteration: 'Rabbir-hamhuma kama rabbayani saghira',
    title: 'dua.parents',
    meaning: 'dua.parentsMeaning',
    source: { book: 'quran', ref: '17:24' },
    keywords: ['parents', 'mother', 'father', 'mom', 'dad', 'maa', 'baap', 'walidain', 'ammi', 'abbu', 'माँ', 'बाप', 'माता', 'पिता', 'वालिदैन', 'والدین', 'ماں', 'باپ', 'والدين'],
  },
  {
    id: 'bothWorlds',
    category: 'quran',
    arabic: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ',
    transliteration: "Rabbana atina fid-dunya hasanatan wa fil-akhirati hasanatan wa qina 'adhaban-nar",
    title: 'dua.bothWorlds',
    meaning: 'dua.bothWorldsMeaning',
    source: { book: 'quran', ref: '2:201' },
    keywords: ['good', 'goodness', 'dunya', 'akhirah', 'akhirat', 'hereafter', 'hell', 'fire', 'jahannam', 'rabbana atina', 'दुनिया', 'आख़िरत', 'भलाई', 'دنیا', 'آخرت', 'بھلائی', 'الآخرة'],
  },
  {
    id: 'travel',
    category: 'occasions',
    arabic: 'سُبْحَانَ الَّذِي سَخَّرَ لَنَا هَذَا وَمَا كُنَّا لَهُ مُقْرِنِينَ وَإِنَّا إِلَى رَبِّنَا لَمُنْقَلِبُونَ',
    transliteration: "Subhanal-ladhi sakhkhara lana hadha wa ma kunna lahu muqrinin, wa inna ila Rabbina lamunqalibun",
    title: 'dua.travel',
    meaning: 'dua.travelMeaning',
    source: { book: 'muslim', ref: '1342' },
    keywords: ['travel', 'traveling', 'journey', 'trip', 'safar', 'ride', 'riding', 'vehicle', 'car', 'bike', 'bus', 'train', 'flight', 'plane', 'gaadi', 'sawari', 'सफ़र', 'सफर', 'यात्रा', 'गाड़ी', 'सवारी', 'سفر', 'سواری', 'گاڑی', 'ركوب'],
  },
  {
    id: 'enterToilet',
    category: 'occasions',
    arabic: 'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْخُبُثِ وَالْخَبَائِثِ',
    transliteration: "Allahumma inni a'udhu bika minal-khubuthi wal-khaba'ith",
    title: 'dua.enterToilet',
    meaning: 'dua.enterToiletMeaning',
    source: { book: 'bukhari', ref: '142' },
    keywords: ['toilet', 'bathroom', 'washroom', 'restroom', 'entering', 'enter', 'going in', 'bathroom jana', 'baitul khala', 'टॉयलेट', 'बाथरूम', 'बैतुल ख़ला', 'بیت الخلاء', 'باتھ روم', 'ٹوائلٹ', 'الخلاء'],
  },
  {
    id: 'leaveToilet',
    category: 'occasions',
    arabic: 'غُفْرَانَكَ',
    transliteration: 'Ghufranak',
    title: 'dua.leaveToilet',
    meaning: 'dua.leaveToiletMeaning',
    source: { book: 'abudawud', ref: '30' },
    keywords: ['toilet', 'bathroom', 'washroom', 'restroom', 'leaving', 'leave', 'coming out', 'exit', 'baitul khala', 'टॉयलेट', 'बाथरूम', 'बैतुल ख़ला', 'بیت الخلاء', 'باتھ روم', 'ٹوائلٹ', 'الخلاء'],
  },
  {
    id: 'anxiety',
    category: 'occasions',
    arabic: 'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ، وَالْعَجْزِ وَالْكَسَلِ، وَالْبُخْلِ وَالْجُبْنِ، وَضَلَعِ الدَّيْنِ وَغَلَبَةِ الرِّجَالِ',
    transliteration: "Allahumma inni a'udhu bika minal-hammi wal-hazan, wal-'ajzi wal-kasal, wal-bukhli wal-jubn, wa dala'id-dayni wa ghalabatir-rijal",
    title: 'dua.anxiety',
    meaning: 'dua.anxietyMeaning',
    source: { book: 'bukhari', ref: '6369' },
    keywords: ['anxiety', 'anxious', 'worry', 'worried', 'stress', 'sad', 'sadness', 'grief', 'depression', 'tension', 'debt', 'loan', 'qarz', 'karz', 'pareshani', 'gham', 'fikr', 'chinta', 'परेशानी', 'ग़म', 'चिंता', 'फ़िक्र', 'क़र्ज़', 'कर्ज', 'پریشانی', 'غم', 'فکر', 'قرض', 'هم', 'حزن'],
  },
  {
    id: 'rain',
    category: 'occasions',
    arabic: 'اللَّهُمَّ صَيِّبًا نَافِعًا',
    transliteration: "Allahumma sayyiban nafi'a",
    title: 'dua.rain',
    meaning: 'dua.rainMeaning',
    source: { book: 'bukhari', ref: '1032' },
    keywords: ['rain', 'raining', 'rainfall', 'monsoon', 'weather', 'barish', 'baarish', 'बारिश', 'वर्षा', 'बरसात', 'بارش', 'برسات', 'مطر'],
  },
  {
    id: 'visitSick',
    category: 'occasions',
    arabic: 'لَا بَأْسَ طَهُورٌ إِنْ شَاءَ اللَّهُ',
    transliteration: "La ba'sa, tahurun in sha Allah",
    title: 'dua.visitSick',
    meaning: 'dua.visitSickMeaning',
    source: { book: 'bukhari', ref: '5656' },
    keywords: ['sick', 'ill', 'illness', 'sickness', 'patient', 'hospital', 'visit', 'visiting', 'health', 'fever', 'bimar', 'beemar', 'bimari', 'mareez', 'iyadat', 'बीमार', 'बीमारी', 'मरीज़', 'अयादत', 'बुख़ार', 'بیمار', 'بیماری', 'مریض', 'عیادت', 'بخار', 'مريض'],
  },
]
