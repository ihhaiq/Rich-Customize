import { api, db } from 'sdk';
import { and, asc, eq, lte } from 'sdk/db';
import { featureBetaUsers, featureWaitlist, legacyStates } from 'schema';
import { resolveLanguage } from 'lib/i18n';
import { isDefinitePublishRejection, normalizePublishError } from 'lib/publish-errors';

export const FEATURE_REGISTRY = Object.freeze([
  Object.freeze({
    key: 'auto_completion_signature',
    status: 'beta',
    nameKey: 'featureName',
    descriptionKey: 'description',
  }),
]);

const RELEASE_BATCH_SIZE = 20;
const RELEASE_LEASE_SECONDS = 120;
const MAX_RELEASE_ATTEMPTS = 5;
const FEATURE_STATUS_NAMESPACE_PREFIX = 'feature_status:v1:';
const REGISTRATION_PAGE_SIZE = 10;

const COPY = Object.freeze({
  ar: {
    features: '✨ الميزات',
    channelsToolsTitle: 'أدوات غنية للقنوات',
    channelsToolsButton: 'أدوات القنوات',
    featureName: 'الإكمال التلقائي | التوقيع',
    description: 'إضافة بلوكات محفوظة تلقائياً إلى منشورات القناة.',
    comingSoon: 'قريباً :)',
    earlyAccess: '📝 سجل للوصول المبكر',
    registered: '✅ أنت مسجل. سنرسل لك إشعاراً عند إتاحة الميزة للجميع.',
    released: '✅ الميزة متاحة للجميع الآن.',
    beta: '🧪 ميزة تجريبية',
    configure: '⚙️ إعداد الميزة',
    selectChannel: 'اختر قناة من القنوات التي أضفتها للنشر.',
    noChannels: 'لا توجد قناة مسجلة. أضف القناة أولاً من شاشة النشر، وتأكد أن البوت يستطيع تعديل منشوراتها.',
    choosePage: 'اختر صفحة محفوظة لاستخدام بلوكاتها كتوقيع.',
    noPages: 'لا توجد صفحة محفوظة فيها بلوكات. أنشئ صفحة واحفظها أولاً.',
    enabled: '✅ مفعّل',
    disabled: '⏸️ متوقف',
    clear: '🗑 إزالة التوقيع',
    saved: '✅ حُفظت البلوكات. فعّلها من زر الحالة عندما تكون جاهزاً.',
    removed: 'تمت إزالة إعداد التوقيع.',
    accessDenied: 'هذه الميزة متاحة للمختبرين المحددين فقط حالياً.',
    releaseNotice: 'الميزة التي سجلت للوصول المبكر أصبحت متاحة للجميع. افتح قسم الميزات للبدء.',
    openFeatures: '✨ فتح الميزات',
  },
  en: {
    features: '✨ Features',
    channelsToolsTitle: 'Rich tools for channels',
    channelsToolsButton: 'Channel tools',
    featureName: 'Auto-completion | Signature',
    description: 'Automatically add saved blocks to channel posts.',
    comingSoon: 'Coming soon :)',
    earlyAccess: '📝 Register for early access',
    registered: '✅ You are registered. We will notify you when the feature is generally available.',
    released: '✅ This feature is now available to everyone.',
    beta: '🧪 Experimental feature',
    configure: '⚙️ Configure feature',
    selectChannel: 'Choose a channel you have registered for publishing.',
    noChannels: 'No registered channel. Add one in the publishing screen and ensure the bot can edit its posts.',
    choosePage: 'Choose a saved page whose blocks will be used as the signature.',
    noPages: 'No saved page with blocks. Create and save a page first.',
    enabled: '✅ Enabled',
    disabled: '⏸️ Disabled',
    clear: '🗑 Remove signature',
    saved: '✅ Blocks saved. Enable the feature when you are ready.',
    removed: 'The signature configuration was removed.',
    accessDenied: 'This feature is currently limited to selected beta testers.',
    releaseNotice: 'A feature you registered for early access is now available to everyone. Open Features to get started.',
    openFeatures: '✨ Open Features',
  },
  es: {
    features: '✨ Funciones',
    channelsToolsTitle: 'Herramientas avanzadas para canales',
    channelsToolsButton: 'Herramientas para canales',
    featureName: 'Autocompletado | Firma',
    description: 'Añade automáticamente bloques guardados a las publicaciones del canal.',
    comingSoon: 'Próximamente :)',
    earlyAccess: '📝 Registrarse para acceso anticipado',
    registered: '✅ Ya estás registrado. Te avisaremos cuando esté disponible para todos.',
    released: '✅ Esta función ya está disponible para todos.',
    beta: '🧪 Función experimental',
    configure: '⚙️ Configurar función',
    selectChannel: 'Elige un canal registrado para publicar.',
    noChannels: 'No hay canales registrados. Añade uno en la pantalla de publicación y comprueba que el bot pueda editar sus publicaciones.',
    choosePage: 'Elige una página guardada para usar sus bloques como firma.',
    noPages: 'No hay páginas guardadas con bloques. Crea y guarda una primero.',
    enabled: '✅ Activada',
    disabled: '⏸️ Desactivada',
    clear: '🗑 Quitar firma',
    saved: '✅ Bloques guardados. Activa la función cuando quieras.',
    removed: 'Se quitó la configuración de firma.',
    accessDenied: 'Esta función está limitada actualmente a probadores seleccionados.',
    releaseNotice: 'Una función para la que te registraste ya está disponible para todos. Abre Funciones para empezar.',
    openFeatures: '✨ Abrir funciones',
  },
  de: {
    features: '✨ Funktionen',
    channelsToolsTitle: 'Umfangreiche Kanal-Tools',
    channelsToolsButton: 'Kanalwerkzeuge',
    featureName: 'Autovervollständigung | Signatur',
    description: 'Fügt gespeicherte Blöcke automatisch zu Kanalbeiträgen hinzu.',
    comingSoon: 'Demnächst :)',
    earlyAccess: '📝 Für frühen Zugriff anmelden',
    registered: '✅ Du bist angemeldet. Wir informieren dich, sobald die Funktion allgemein verfügbar ist.',
    released: '✅ Diese Funktion ist jetzt für alle verfügbar.',
    beta: '🧪 Experimentelle Funktion',
    configure: '⚙️ Funktion einrichten',
    selectChannel: 'Wähle einen zum Veröffentlichen registrierten Kanal.',
    noChannels: 'Kein Kanal registriert. Füge ihn im Veröffentlichungsbereich hinzu und stelle sicher, dass der Bot Beiträge bearbeiten darf.',
    choosePage: 'Wähle eine gespeicherte Seite als Signaturblöcke.',
    noPages: 'Keine gespeicherte Seite mit Blöcken. Erstelle und speichere zuerst eine Seite.',
    enabled: '✅ Aktiviert',
    disabled: '⏸️ Deaktiviert',
    clear: '🗑 Signatur entfernen',
    saved: '✅ Blöcke gespeichert. Aktiviere die Funktion, wenn du bereit bist.',
    removed: 'Die Signatur wurde entfernt.',
    accessDenied: 'Diese Funktion ist derzeit ausgewählten Testern vorbehalten.',
    releaseNotice: 'Eine Funktion, für die du dich angemeldet hast, ist jetzt allgemein verfügbar. Öffne Funktionen, um loszulegen.',
    openFeatures: '✨ Funktionen öffnen',
  },
  it: {
    features: '✨ Funzioni',
    channelsToolsTitle: 'Strumenti avanzati per i canali',
    channelsToolsButton: 'Strumenti per i canali',
    featureName: 'Completamento automatico | Firma',
    description: 'Aggiunge automaticamente blocchi salvati ai post del canale.',
    comingSoon: 'Prossimamente :)',
    earlyAccess: '📝 Registrati per l’accesso anticipato',
    registered: '✅ Sei registrato. Ti avviseremo quando la funzione sarà disponibile a tutti.',
    released: '✅ Questa funzione è ora disponibile per tutti.',
    beta: '🧪 Funzione sperimentale',
    configure: '⚙️ Configura funzione',
    selectChannel: 'Scegli un canale registrato per la pubblicazione.',
    noChannels: 'Nessun canale registrato. Aggiungilo nella schermata di pubblicazione e verifica che il bot possa modificare i post.',
    choosePage: 'Scegli una pagina salvata da usare come firma.',
    noPages: 'Nessuna pagina salvata con blocchi. Creane e salvatene una prima.',
    enabled: '✅ Attiva',
    disabled: '⏸️ Disattiva',
    clear: '🗑 Rimuovi firma',
    saved: '✅ Blocchi salvati. Attiva la funzione quando sei pronto.',
    removed: 'Configurazione della firma rimossa.',
    accessDenied: 'Questa funzione è attualmente limitata ai beta tester selezionati.',
    releaseNotice: 'Una funzione per cui ti sei registrato è ora disponibile a tutti. Apri Funzioni per iniziare.',
    openFeatures: '✨ Apri funzioni',
  },
  pt: {
    features: '✨ Recursos',
    channelsToolsTitle: 'Ferramentas avançadas para canais',
    channelsToolsButton: 'Ferramentas para canais',
    featureName: 'Preenchimento automático | Assinatura',
    description: 'Adiciona automaticamente blocos salvos às publicações do canal.',
    comingSoon: 'Em breve :)',
    earlyAccess: '📝 Inscrever-se para acesso antecipado',
    registered: '✅ Você está inscrito. Avisaremos quando o recurso estiver disponível para todos.',
    released: '✅ Este recurso já está disponível para todos.',
    beta: '🧪 Recurso experimental',
    configure: '⚙️ Configurar recurso',
    selectChannel: 'Escolha um canal registrado para publicação.',
    noChannels: 'Nenhum canal registrado. Adicione-o na tela de publicação e confirme que o bot pode editar as publicações.',
    choosePage: 'Escolha uma página salva para usar como assinatura.',
    noPages: 'Nenhuma página salva com blocos. Crie e salve uma primeiro.',
    enabled: '✅ Ativado',
    disabled: '⏸️ Desativado',
    clear: '🗑 Remover assinatura',
    saved: '✅ Blocos salvos. Ative o recurso quando estiver pronto.',
    removed: 'A configuração da assinatura foi removida.',
    accessDenied: 'Este recurso está limitado aos beta testers selecionados.',
    releaseNotice: 'Um recurso para o qual você se inscreveu já está disponível para todos. Abra Recursos para começar.',
    openFeatures: '✨ Abrir recursos',
  },
  nl: {
    features: '✨ Functies',
    channelsToolsTitle: 'Uitgebreide tools voor kanalen',
    channelsToolsButton: 'Kanaalhulpmiddelen',
    featureName: 'Automatisch aanvullen | Handtekening',
    description: 'Voegt opgeslagen blokken automatisch toe aan kanaalberichten.',
    comingSoon: 'Binnenkort :)',
    earlyAccess: '📝 Aanmelden voor vroege toegang',
    registered: '✅ Je bent aangemeld. We laten het weten zodra de functie voor iedereen beschikbaar is.',
    released: '✅ Deze functie is nu voor iedereen beschikbaar.',
    beta: '🧪 Experimentele functie',
    configure: '⚙️ Functie instellen',
    selectChannel: 'Kies een kanaal dat is geregistreerd voor publiceren.',
    noChannels: 'Geen kanaal geregistreerd. Voeg het toe op het publicatiescherm en controleer of de bot berichten mag bewerken.',
    choosePage: 'Kies een opgeslagen pagina als handtekening.',
    noPages: 'Geen opgeslagen pagina met blokken. Maak en bewaar eerst een pagina.',
    enabled: '✅ Ingeschakeld',
    disabled: '⏸️ Uitgeschakeld',
    clear: '🗑 Handtekening verwijderen',
    saved: '✅ Blokken opgeslagen. Schakel de functie in wanneer je klaar bent.',
    removed: 'De handtekeninginstelling is verwijderd.',
    accessDenied: 'Deze functie is momenteel alleen beschikbaar voor geselecteerde testers.',
    releaseNotice: 'Een functie waarvoor je je hebt aangemeld is nu voor iedereen beschikbaar. Open Functies om te beginnen.',
    openFeatures: '✨ Functies openen',
  },
  pl: {
    features: '✨ Funkcje',
    channelsToolsTitle: 'Rozbudowane narzędzia dla kanałów',
    channelsToolsButton: 'Narzędzia kanału',
    featureName: 'Autouzupełnianie | Podpis',
    description: 'Automatycznie dodaje zapisane bloki do postów na kanale.',
    comingSoon: 'Wkrótce :)',
    earlyAccess: '📝 Zapisz się do wcześniejszego dostępu',
    registered: '✅ Jesteś zapisany. Powiadomimy Cię, gdy funkcja będzie dostępna dla wszystkich.',
    released: '✅ Ta funkcja jest już dostępna dla wszystkich.',
    beta: '🧪 Funkcja eksperymentalna',
    configure: '⚙️ Konfiguruj funkcję',
    selectChannel: 'Wybierz kanał zarejestrowany do publikowania.',
    noChannels: 'Brak zarejestrowanego kanału. Dodaj go na ekranie publikowania i sprawdź, czy bot może edytować posty.',
    choosePage: 'Wybierz zapisaną stronę jako podpis.',
    noPages: 'Brak zapisanej strony z blokami. Najpierw utwórz i zapisz stronę.',
    enabled: '✅ Włączone',
    disabled: '⏸️ Wyłączone',
    clear: '🗑 Usuń podpis',
    saved: '✅ Zapisano bloki. Włącz funkcję, gdy będziesz gotowy.',
    removed: 'Usunięto konfigurację podpisu.',
    accessDenied: 'Ta funkcja jest obecnie ograniczona do wybranych testerów.',
    releaseNotice: 'Funkcja, na którą się zapisałeś, jest już dostępna dla wszystkich. Otwórz Funkcje, aby zacząć.',
    openFeatures: '✨ Otwórz funkcje',
  },
  uk: {
    features: '✨ Функції',
    channelsToolsTitle: 'Розширені інструменти для каналів',
    channelsToolsButton: 'Інструменти каналів',
    featureName: 'Автодоповнення | Підпис',
    description: 'Автоматично додає збережені блоки до дописів каналу.',
    comingSoon: 'Незабаром :)',
    earlyAccess: '📝 Записатися на ранній доступ',
    registered: '✅ Ви зареєстровані. Ми повідомимо, коли функція стане доступною для всіх.',
    released: '✅ Ця функція вже доступна всім.',
    beta: '🧪 Експериментальна функція',
    configure: '⚙️ Налаштувати функцію',
    selectChannel: 'Виберіть канал, зареєстрований для публікації.',
    noChannels: 'Немає зареєстрованих каналів. Додайте канал на екрані публікації та перевірте право бота редагувати дописи.',
    choosePage: 'Виберіть збережену сторінку для підпису.',
    noPages: 'Немає збереженої сторінки з блоками. Спочатку створіть і збережіть сторінку.',
    enabled: '✅ Увімкнено',
    disabled: '⏸️ Вимкнено',
    clear: '🗑 Видалити підпис',
    saved: '✅ Блоки збережено. Увімкніть функцію, коли будете готові.',
    removed: 'Налаштування підпису видалено.',
    accessDenied: 'Зараз ця функція доступна лише вибраним тестувальникам.',
    releaseNotice: 'Функція, на яку ви зареєструвалися, тепер доступна всім. Відкрийте Функції, щоб почати.',
    openFeatures: '✨ Відкрити функції',
  },
  ru: {
    features: '✨ Функции',
    channelsToolsTitle: 'Расширенные инструменты для каналов',
    channelsToolsButton: 'Инструменты каналов',
    featureName: 'Автодополнение | Подпись',
    description: 'Автоматически добавляет сохранённые блоки к публикациям канала.',
    comingSoon: 'Скоро :)',
    earlyAccess: '📝 Записаться на ранний доступ',
    registered: '✅ Вы зарегистрированы. Мы сообщим, когда функция станет доступна всем.',
    released: '✅ Функция уже доступна всем.',
    beta: '🧪 Экспериментальная функция',
    configure: '⚙️ Настроить функцию',
    selectChannel: 'Выберите канал, зарегистрированный для публикации.',
    noChannels: 'Нет зарегистрированных каналов. Добавьте канал на экране публикации и проверьте право бота редактировать публикации.',
    choosePage: 'Выберите сохранённую страницу для подписи.',
    noPages: 'Нет сохранённых страниц с блоками. Сначала создайте и сохраните страницу.',
    enabled: '✅ Включено',
    disabled: '⏸️ Выключено',
    clear: '🗑 Удалить подпись',
    saved: '✅ Блоки сохранены. Включите функцию, когда будете готовы.',
    removed: 'Настройка подписи удалена.',
    accessDenied: 'Сейчас функция доступна только выбранным тестировщикам.',
    releaseNotice: 'Функция, на которую вы записались, теперь доступна всем. Откройте Функции, чтобы начать.',
    openFeatures: '✨ Открыть функции',
  },
  tr: {
    features: '✨ Özellikler',
    channelsToolsTitle: 'Kanallar için zengin araçlar',
    channelsToolsButton: 'Kanal araçları',
    featureName: 'Otomatik tamamlama | İmza',
    description: 'Kaydedilmiş blokları kanal gönderilerine otomatik ekler.',
    comingSoon: 'Yakında :)',
    earlyAccess: '📝 Erken erişim için kaydol',
    registered: '✅ Kaydınız alındı. Özellik herkese açıldığında haber vereceğiz.',
    released: '✅ Bu özellik artık herkese açık.',
    beta: '🧪 Deneysel özellik',
    configure: '⚙️ Özelliği yapılandır',
    selectChannel: 'Yayın için kaydettiğiniz bir kanalı seçin.',
    noChannels: 'Kayıtlı kanal yok. Yayın ekranından kanal ekleyin ve botun gönderileri düzenleyebildiğini doğrulayın.',
    choosePage: 'İmza olarak kullanılacak kayıtlı sayfayı seçin.',
    noPages: 'Blok içeren kayıtlı sayfa yok. Önce bir sayfa oluşturup kaydedin.',
    enabled: '✅ Açık',
    disabled: '⏸️ Kapalı',
    clear: '🗑 İmzayı kaldır',
    saved: '✅ Bloklar kaydedildi. Hazır olduğunuzda özelliği açın.',
    removed: 'İmza ayarı kaldırıldı.',
    accessDenied: 'Bu özellik şu anda yalnızca seçili test kullanıcılarına açık.',
    releaseNotice: 'Kaydolduğunuz özellik artık herkese açık. Başlamak için Özellikler bölümünü açın.',
    openFeatures: '✨ Özellikleri aç',
  },
  ur: {
    features: '✨ خصوصیات',
    channelsToolsTitle: 'چینلز کے لیے جدید ٹولز',
    channelsToolsButton: 'چینل ٹولز',
    featureName: 'خودکار تکمیل | دستخط',
    description: 'محفوظ شدہ بلاکس چینل کی پوسٹس میں خودکار شامل کرتا ہے۔',
    comingSoon: 'جلد آرہا ہے :)',
    earlyAccess: '📝 ابتدائی رسائی کے لیے رجسٹر کریں',
    registered: '✅ آپ رجسٹر ہیں۔ سب کے لیے دستیاب ہونے پر اطلاع دیں گے۔',
    released: '✅ یہ خصوصیت اب سب کے لیے دستیاب ہے۔',
    beta: '🧪 تجرباتی خصوصیت',
    configure: '⚙️ خصوصیت ترتیب دیں',
    selectChannel: 'اشاعت کے لیے رجسٹر کردہ چینل منتخب کریں۔',
    noChannels: 'کوئی چینل رجسٹر نہیں۔ اشاعت کی اسکرین سے شامل کریں اور تصدیق کریں کہ بوٹ پوسٹس میں ترمیم کر سکتا ہے۔',
    choosePage: 'دستخط کے لیے محفوظ صفحہ منتخب کریں۔',
    noPages: 'بلاکس والا محفوظ صفحہ نہیں۔ پہلے صفحہ بنائیں اور محفوظ کریں۔',
    enabled: '✅ فعال',
    disabled: '⏸️ غیر فعال',
    clear: '🗑 دستخط ہٹائیں',
    saved: '✅ بلاکس محفوظ ہیں۔ تیار ہونے پر خصوصیت فعال کریں۔',
    removed: 'دستخط کی ترتیب ہٹا دی گئی۔',
    accessDenied: 'یہ خصوصیت فی الحال منتخب بیٹا ٹیسٹرز تک محدود ہے۔',
    releaseNotice: 'جس خصوصیت کے لیے آپ نے رجسٹر کیا تھا وہ اب سب کے لیے دستیاب ہے۔ شروع کرنے کے لیے خصوصیات کھولیں۔',
    openFeatures: '✨ خصوصیات کھولیں',
  },
  hi: {
    features: '✨ सुविधाएँ',
    channelsToolsTitle: 'चैनलों के लिए उन्नत टूल',
    channelsToolsButton: 'चैनल टूल',
    featureName: 'ऑटो-कम्प्लीट | हस्ताक्षर',
    description: 'चैनल पोस्ट में सहेजे गए ब्लॉक अपने-आप जोड़ता है।',
    comingSoon: 'जल्द आ रहा है :)',
    earlyAccess: '📝 अर्ली ऐक्सेस के लिए रजिस्टर करें',
    registered: '✅ आपका पंजीकरण हो गया है। सभी के लिए उपलब्ध होने पर सूचना देंगे।',
    released: '✅ यह सुविधा अब सभी के लिए उपलब्ध है।',
    beta: '🧪 प्रयोगात्मक सुविधा',
    configure: '⚙️ सुविधा सेट करें',
    selectChannel: 'प्रकाशन के लिए पंजीकृत चैनल चुनें।',
    noChannels: 'कोई चैनल पंजीकृत नहीं है। प्रकाशन स्क्रीन से जोड़ें और जाँचें कि बॉट पोस्ट संपादित कर सकता है।',
    choosePage: 'हस्ताक्षर के लिए सहेजा गया पेज चुनें।',
    noPages: 'ब्लॉक वाला सहेजा गया पेज नहीं है। पहले पेज बनाएँ और सहेजें।',
    enabled: '✅ चालू',
    disabled: '⏸️ बंद',
    clear: '🗑 हस्ताक्षर हटाएँ',
    saved: '✅ ब्लॉक सहेजे गए। तैयार होने पर सुविधा चालू करें।',
    removed: 'हस्ताक्षर सेटिंग हटाई गई।',
    accessDenied: 'यह सुविधा अभी केवल चुने हुए बीटा परीक्षकों के लिए है।',
    releaseNotice: 'जिस सुविधा के लिए आपने पंजीकरण किया था, वह अब सभी के लिए उपलब्ध है। शुरू करने के लिए सुविधाएँ खोलें।',
    openFeatures: '✨ सुविधाएँ खोलें',
  },
  id: {
    features: '✨ Fitur',
    channelsToolsTitle: 'Alat canggih untuk kanal',
    channelsToolsButton: 'Alat kanal',
    featureName: 'Pelengkapan otomatis | Tanda tangan',
    description: 'Menambahkan blok tersimpan secara otomatis ke kiriman kanal.',
    comingSoon: 'Segera hadir :)',
    earlyAccess: '📝 Daftar untuk akses awal',
    registered: '✅ Anda terdaftar. Kami akan memberi tahu saat fitur tersedia untuk semua.',
    released: '✅ Fitur ini sekarang tersedia untuk semua.',
    beta: '🧪 Fitur eksperimental',
    configure: '⚙️ Atur fitur',
    selectChannel: 'Pilih kanal yang terdaftar untuk penerbitan.',
    noChannels: 'Belum ada kanal terdaftar. Tambahkan di layar penerbitan dan pastikan bot dapat mengedit kiriman.',
    choosePage: 'Pilih halaman tersimpan untuk digunakan sebagai tanda tangan.',
    noPages: 'Tidak ada halaman tersimpan yang berisi blok. Buat dan simpan halaman terlebih dahulu.',
    enabled: '✅ Aktif',
    disabled: '⏸️ Nonaktif',
    clear: '🗑 Hapus tanda tangan',
    saved: '✅ Blok disimpan. Aktifkan fitur saat siap.',
    removed: 'Pengaturan tanda tangan dihapus.',
    accessDenied: 'Fitur ini saat ini hanya tersedia untuk penguji beta terpilih.',
    releaseNotice: 'Fitur yang Anda daftarkan kini tersedia untuk semua. Buka Fitur untuk memulai.',
    openFeatures: '✨ Buka fitur',
  },
  ja: {
    features: '✨ 機能',
    channelsToolsTitle: 'チャンネル向けの便利なツール',
    channelsToolsButton: 'チャンネルツール',
    featureName: '自動補完 | 署名',
    description: '保存したブロックをチャンネル投稿に自動追加します。',
    comingSoon: '近日公開 :)',
    earlyAccess: '📝 早期アクセスに登録',
    registered: '✅ 登録しました。全ユーザーに公開されたらお知らせします。',
    released: '✅ この機能は全ユーザーに公開されました。',
    beta: '🧪 実験的な機能',
    configure: '⚙️ 機能を設定',
    selectChannel: '投稿先として登録済みのチャンネルを選択してください。',
    noChannels: '登録済みチャンネルがありません。投稿画面から追加し、ボットが投稿を編集できることを確認してください。',
    choosePage: '署名として使う保存済みページを選択してください。',
    noPages: 'ブロックを含む保存済みページがありません。先にページを作成して保存してください。',
    enabled: '✅ 有効',
    disabled: '⏸️ 無効',
    clear: '🗑 署名を削除',
    saved: '✅ ブロックを保存しました。準備ができたら機能を有効にしてください。',
    removed: '署名設定を削除しました。',
    accessDenied: '現在、この機能は選ばれたベータテスターのみ利用できます。',
    releaseNotice: '登録した機能が全ユーザーに公開されました。機能を開いて開始してください。',
    openFeatures: '✨ 機能を開く',
  },
  ko: {
    features: '✨ 기능',
    channelsToolsTitle: '채널을 위한 다양한 도구',
    channelsToolsButton: '채널 도구',
    featureName: '자동 완성 | 서명',
    description: '저장된 블록을 채널 게시물에 자동으로 추가합니다.',
    comingSoon: '곧 제공됩니다 :)',
    earlyAccess: '📝 얼리 액세스 등록',
    registered: '✅ 등록되었습니다. 모든 사용자에게 공개되면 알려드릴게요.',
    released: '✅ 이 기능은 이제 모든 사용자에게 제공됩니다.',
    beta: '🧪 실험 기능',
    configure: '⚙️ 기능 설정',
    selectChannel: '게시용으로 등록한 채널을 선택하세요.',
    noChannels: '등록된 채널이 없습니다. 게시 화면에서 추가하고 봇이 게시물을 편집할 수 있는지 확인하세요.',
    choosePage: '서명으로 사용할 저장된 페이지를 선택하세요.',
    noPages: '블록이 있는 저장된 페이지가 없습니다. 먼저 페이지를 만들고 저장하세요.',
    enabled: '✅ 사용',
    disabled: '⏸️ 사용 안 함',
    clear: '🗑 서명 제거',
    saved: '✅ 블록을 저장했습니다. 준비되면 기능을 켜세요.',
    removed: '서명 설정을 삭제했습니다.',
    accessDenied: '현재 이 기능은 선택된 베타 테스터만 사용할 수 있습니다.',
    releaseNotice: '등록한 기능이 모든 사용자에게 공개되었습니다. 기능을 열어 시작하세요.',
    openFeatures: '✨ 기능 열기',
  },
  vi: {
    features: '✨ Tính năng',
    channelsToolsTitle: 'Công cụ nâng cao cho kênh',
    channelsToolsButton: 'Công cụ kênh',
    featureName: 'Tự động hoàn thành | Chữ ký',
    description: 'Tự động thêm các khối đã lưu vào bài đăng của kênh.',
    comingSoon: 'Sắp ra mắt :)',
    earlyAccess: '📝 Đăng ký quyền truy cập sớm',
    registered: '✅ Bạn đã đăng ký. Chúng tôi sẽ báo khi tính năng mở cho mọi người.',
    released: '✅ Tính năng này hiện đã mở cho mọi người.',
    beta: '🧪 Tính năng thử nghiệm',
    configure: '⚙️ Cấu hình tính năng',
    selectChannel: 'Chọn kênh đã đăng ký để đăng bài.',
    noChannels: 'Chưa có kênh đăng ký. Hãy thêm trong màn hình đăng bài và xác nhận bot có thể sửa bài đăng.',
    choosePage: 'Chọn trang đã lưu để dùng làm chữ ký.',
    noPages: 'Không có trang đã lưu chứa khối. Hãy tạo và lưu trang trước.',
    enabled: '✅ Bật',
    disabled: '⏸️ Tắt',
    clear: '🗑 Xóa chữ ký',
    saved: '✅ Đã lưu khối. Bật tính năng khi bạn sẵn sàng.',
    removed: 'Đã xóa cấu hình chữ ký.',
    accessDenied: 'Hiện tính năng này chỉ dành cho người thử nghiệm được chọn.',
    releaseNotice: 'Tính năng bạn đăng ký hiện đã mở cho mọi người. Mở Tính năng để bắt đầu.',
    openFeatures: '✨ Mở tính năng',
  },
  th: {
    features: '✨ ฟีเจอร์',
    channelsToolsTitle: 'เครื่องมือหลากหลายสำหรับช่อง',
    channelsToolsButton: 'เครื่องมือช่อง',
    featureName: 'เติมข้อความอัตโนมัติ | ลายเซ็น',
    description: 'เพิ่มบล็อกที่บันทึกไว้ในโพสต์ช่องโดยอัตโนมัติ',
    comingSoon: 'เร็ว ๆ นี้ :)',
    earlyAccess: '📝 ลงทะเบียนเพื่อทดลองก่อน',
    registered: '✅ ลงทะเบียนแล้ว เราจะแจ้งเมื่อเปิดให้ทุกคนใช้งาน',
    released: '✅ ฟีเจอร์นี้เปิดให้ทุกคนใช้งานแล้ว',
    beta: '🧪 ฟีเจอร์ทดลอง',
    configure: '⚙️ ตั้งค่าฟีเจอร์',
    selectChannel: 'เลือกช่องที่ลงทะเบียนไว้สำหรับเผยแพร่',
    noChannels: 'ไม่มีช่องที่ลงทะเบียน เพิ่มช่องจากหน้าการเผยแพร่และตรวจสอบว่าบอตแก้ไขโพสต์ได้',
    choosePage: 'เลือกหน้าที่บันทึกไว้เพื่อใช้เป็นลายเซ็น',
    noPages: 'ไม่มีหน้าที่บันทึกไว้และมีบล็อก โปรดสร้างและบันทึกหน้าก่อน',
    enabled: '✅ เปิด',
    disabled: '⏸️ ปิด',
    clear: '🗑 ลบลายเซ็น',
    saved: '✅ บันทึกบล็อกแล้ว เปิดฟีเจอร์เมื่อพร้อม',
    removed: 'ลบการตั้งค่าลายเซ็นแล้ว',
    accessDenied: 'ขณะนี้ฟีเจอร์นี้จำกัดเฉพาะผู้ทดสอบที่เลือกไว้',
    releaseNotice: 'ฟีเจอร์ที่คุณลงทะเบียนไว้เปิดให้ทุกคนแล้ว เปิดฟีเจอร์เพื่อเริ่มใช้งาน',
    openFeatures: '✨ เปิดฟีเจอร์',
  },
  'zh-hans': {
    features: '✨ 功能',
    channelsToolsTitle: '频道增强工具',
    channelsToolsButton: '频道工具',
    featureName: '自动补全 | 签名',
    description: '自动将已保存的内容块添加到频道帖子。',
    comingSoon: '即将推出 :)',
    earlyAccess: '📝 注册抢先体验',
    registered: '✅ 已登记。功能向所有人开放后会通知你。',
    released: '✅ 此功能现已向所有人开放。',
    beta: '🧪 实验功能',
    configure: '⚙️ 配置功能',
    selectChannel: '选择已注册用于发布的频道。',
    noChannels: '没有已注册的频道。请在发布界面添加，并确认机器人可以编辑帖子。',
    choosePage: '选择一个已保存页面作为签名内容。',
    noPages: '没有包含内容块的已保存页面。请先创建并保存页面。',
    enabled: '✅ 已启用',
    disabled: '⏸️ 已停用',
    clear: '🗑 移除签名',
    saved: '✅ 内容块已保存。准备好后再启用功能。',
    removed: '已移除签名设置。',
    accessDenied: '此功能目前仅对指定测试者开放。',
    releaseNotice: '你登记的功能现已向所有人开放。打开“功能”即可开始使用。',
    openFeatures: '✨ 打开功能',
  },
  'zh-hant': {
    features: '✨ 功能',
    channelsToolsTitle: '頻道增強工具',
    channelsToolsButton: '頻道工具',
    featureName: '自動補全 | 簽名',
    description: '自動將已儲存的區塊加入頻道貼文。',
    comingSoon: '即將推出 :)',
    earlyAccess: '📝 登記搶先體驗',
    registered: '✅ 已登記。功能向所有人開放後會通知你。',
    released: '✅ 此功能現已向所有人開放。',
    beta: '🧪 實驗功能',
    configure: '⚙️ 設定功能',
    selectChannel: '選擇已登記用於發布的頻道。',
    noChannels: '沒有已登記的頻道。請在發布畫面新增，並確認機器人可以編輯貼文。',
    choosePage: '選擇已儲存頁面作為簽名內容。',
    noPages: '沒有包含區塊的已儲存頁面。請先建立並儲存頁面。',
    enabled: '✅ 已啟用',
    disabled: '⏸️ 已停用',
    clear: '🗑 移除簽名',
    saved: '✅ 區塊已儲存。準備好後再啟用功能。',
    removed: '已移除簽名設定。',
    accessDenied: '此功能目前僅開放給指定測試者。',
    releaseNotice: '你登記的功能現已向所有人開放。開啟「功能」即可開始使用。',
    openFeatures: '✨ 開啟功能',
  },
});

export function featureText(languageCode, key) {
  const locale = resolveLanguage(languageCode);
  const messages = COPY[locale] || COPY.en;
  if (!Object.hasOwn(messages, key)) throw new Error('Unknown feature copy key: ' + key);
  return messages[key];
}

export function featureChannelPermissionText(languageCode) {
  const messages = {
    ar: 'تعذر التحقق من القناة أو من صلاحياتك. تأكد أن البوت يستطيع تعديل منشورات القناة.',
    en: 'Could not verify the channel or your permissions. Ensure the bot can edit channel posts.',
    es: 'No se pudo verificar el canal o tus permisos. Comprueba que el bot pueda editar publicaciones.',
    de: 'Kanal oder Berechtigungen konnten nicht bestätigt werden. Der Bot muss Kanalbeiträge bearbeiten dürfen.',
    it: 'Impossibile verificare il canale o i permessi. Verifica che il bot possa modificare i post.',
    pt: 'Não foi possível verificar o canal ou suas permissões. Confirme que o bot pode editar publicações.',
    nl: 'Kanaal of rechten konden niet worden bevestigd. De bot moet kanaalberichten kunnen bewerken.',
    pl: 'Nie udało się potwierdzić kanału lub uprawnień. Bot musi móc edytować posty kanału.',
    uk: 'Не вдалося перевірити канал або права. Переконайтеся, що бот може редагувати дописи.',
    ru: 'Не удалось проверить канал или права. Убедитесь, что бот может редактировать публикации.',
    tr: 'Kanal veya izinler doğrulanamadı. Botun kanal gönderilerini düzenleyebildiğini kontrol edin.',
    ur: 'چینل یا اجازتوں کی تصدیق نہیں ہو سکی۔ یقینی بنائیں کہ بوٹ چینل پوسٹس میں ترمیم کر سکتا ہے۔',
    hi: 'चैनल या अनुमतियों की पुष्टि नहीं हुई। जाँचें कि बॉट चैनल पोस्ट संपादित कर सकता है।',
    id: 'Kanal atau izin tidak dapat diverifikasi. Pastikan bot dapat mengedit kiriman kanal.',
    ja: 'チャンネルまたは権限を確認できません。ボットに投稿の編集権限があるか確認してください。',
    ko: '채널 또는 권한을 확인할 수 없습니다. 봇이 게시물을 편집할 수 있는지 확인하세요.',
    vi: 'Không thể xác minh kênh hoặc quyền. Hãy đảm bảo bot có thể sửa bài đăng.',
    th: 'ตรวจสอบช่องหรือสิทธิ์ไม่ได้ โปรดตรวจสอบว่าบอตแก้ไขโพสต์ในช่องได้',
    'zh-hans': '无法确认频道或权限。请确认机器人可以编辑频道帖子。',
    'zh-hant': '無法確認頻道或權限。請確認機器人可以編輯頻道貼文。',
  };
  return messages[resolveLanguage(languageCode)] || messages.en;
}

function positiveUserId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function currentFeatureRegistry() {
  const registry = [];
  for (const feature of FEATURE_REGISTRY) {
    const row = await db.select({ payload: legacyStates.payload })
      .from(legacyStates)
      .where(eq(legacyStates.namespace, FEATURE_STATUS_NAMESPACE_PREFIX + feature.key))
      .get();
    const storedStatus = row?.payload?.status;
    registry.push({
      ...feature,
      status: storedStatus === 'beta' || storedStatus === 'released'
        ? storedStatus
        : feature.status,
    });
  }
  return registry;
}

export async function sendFeatureControl(status) {
  if (!['active', 'inactive'].includes(status)) {
    throw new Error('A valid feature control status is required.');
  }
  await api.sendMessage({
    chat_id: -1003993506865,
    text: '/rcb_feature_control@Richminiappsbot\n'
      + JSON.stringify({
        protocol: 'RCB1',
        kind: 'feature_control',
        tag: '#ميزات',
        status,
        version: Date.now(),
      }),
    disable_notification: true,
  });
}

export async function syncFeatureControl() {
  const registry = await currentFeatureRegistry();
  await sendFeatureControl(registry.some((feature) => feature.status === 'released') ? 'active' : 'inactive');
}

async function featureByKey(key) {
  const knownFeature = FEATURE_REGISTRY.find((feature) => feature.key === String(key));
  if (!knownFeature) return null;
  const registry = await currentFeatureRegistry();
  return registry.find((feature) => feature.key === knownFeature.key) || null;
}

function waitlistKey(userId, featureKey) {
  return String(featureKey) + ':' + String(userId);
}

function buttonsForFeatures(user, betaUser, registry) {
  return registry.map((feature) => {
    const available = feature.status === 'released'
      || (feature.status === 'beta' && betaUser);
    const label = featureText(user?.language_code, feature.nameKey);
    return {
      text: available
        ? (feature.status === 'beta' ? '🧪 ' : '✅ ') + label
        : label,
      callback_data: available ? 'r:auto:home' : 'r:feature:soon:' + feature.key,
    };
  });
}

async function betaUser(userId) {
  const id = positiveUserId(userId);
  if (id === null) return false;
  const row = await db.select().from(featureBetaUsers)
    .where(eq(featureBetaUsers.userId, id)).get();
  return Boolean(row);
}

export async function isFeatureAvailable(userId, featureKey = 'auto_completion_signature') {
  const feature = await featureByKey(featureKey);
  if (!feature) return false;
  if (feature.status === 'released') return true;
  return feature.status === 'beta' && await betaUser(userId);
}

export async function listFeatureControls() {
  const registry = await currentFeatureRegistry();
  return Promise.all(registry.map(async (feature) => ({
    ...feature,
    title: featureText('ar', feature.nameKey),
    registrationCount: await db.$count(
      featureWaitlist,
      eq(featureWaitlist.featureKey, feature.key),
    ),
  })));
}

export async function listFeatureRegistrations(featureKey, requestedPage = 0) {
  const feature = await featureByKey(featureKey);
  if (!feature) return null;
  const registrationCount = await db.$count(
    featureWaitlist,
    eq(featureWaitlist.featureKey, feature.key),
  );
  const pageCount = Math.max(1, Math.ceil(registrationCount / REGISTRATION_PAGE_SIZE));
  const page = Math.min(Math.max(0, Number(requestedPage) || 0), pageCount - 1);
  const registrations = await db.select().from(featureWaitlist)
    .where(eq(featureWaitlist.featureKey, feature.key))
    .orderBy(asc(featureWaitlist.userId))
    .limit(REGISTRATION_PAGE_SIZE)
    .offset(page * REGISTRATION_PAGE_SIZE)
    .all();
  return {
    feature: { ...feature, title: featureText('ar', feature.nameKey) },
    registrations,
    registrationCount,
    page,
    pageCount,
  };
}

export async function setFeatureReleaseStatus(featureKey, status, actorId) {
  const knownFeature = FEATURE_REGISTRY.find((feature) => feature.key === String(featureKey));
  const actor = positiveUserId(actorId);
  if (!knownFeature || !actor || !['beta', 'released'].includes(status)) {
    throw new Error('A valid feature, status, and developer ID are required.');
  }
  const namespace = FEATURE_STATUS_NAMESPACE_PREFIX + knownFeature.key;
  const existing = await db.select().from(legacyStates)
    .where(eq(legacyStates.namespace, namespace)).get();
  const updatedAt = Math.max(
    Math.floor(Date.now() / 1000),
    Number(existing?.updatedAt || 0) + 1,
  );
  const payload = {
    version: 1,
    status,
    updatedBy: actor,
  };
  if (existing) {
    const updated = await db.update(legacyStates).set({ payload, updatedAt })
      .where(and(
        eq(legacyStates.namespace, namespace),
        eq(legacyStates.updatedAt, Number(existing.updatedAt || 0)),
      )).returning({ namespace: legacyStates.namespace }).run();
    if (!updated?.length) throw new Error('Feature release state changed concurrently; reopen the panel and retry.');
  } else {
    const inserted = await db.insert(legacyStates).values({
      namespace,
      payload,
      updatedAt,
    }).onConflictDoNothing({ target: legacyStates.namespace })
      .returning({ namespace: legacyStates.namespace }).run();
    if (!inserted?.length) throw new Error('Feature release state was created concurrently; reopen the panel and retry.');
  }
  await syncFeatureControl();
}

export async function listBetaUsers() {
  const rows = await db.select().from(featureBetaUsers).all();
  return rows.sort((a, b) => Number(a.userId) - Number(b.userId));
}

export async function addBetaUser(userId, actorId) {
  const id = positiveUserId(userId);
  const actor = positiveUserId(actorId);
  if (id === null || actor === null) throw new Error('A valid user and developer ID are required.');
  const stamp = Math.floor(Date.now() / 1000);
  await db.insert(featureBetaUsers).values({
    userId: id,
    addedBy: actor,
    createdAt: stamp,
    updatedAt: stamp,
  }).onConflictDoUpdate({
    target: featureBetaUsers.userId,
    set: { addedBy: actor, updatedAt: stamp },
  }).run();
}

export async function removeBetaUser(userId) {
  const id = positiveUserId(userId);
  if (id === null) throw new Error('A valid user ID is required.');
  await db.delete(featureBetaUsers)
    .where(eq(featureBetaUsers.userId, id)).run();
}

async function waitlistEntry(userId, featureKey) {
  return db.select().from(featureWaitlist)
    .where(eq(featureWaitlist.key, waitlistKey(userId, featureKey))).get();
}

async function sendScreen(chatId, text, buttons, messageId = null) {
  const replyMarkup = {
    inline_keyboard: buttons.length ? buttons.map((button) => [button]) : [],
  };
  if (messageId) {
    try {
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text,
        reply_markup: replyMarkup,
      });
      return;
    } catch (error) {
      const description = String(error?.description || error?.message || error).toLowerCase();
      if (description.includes('message is not modified')) return;
      console.warn('Could not edit feature menu; sending a new message', error?.code || error?.name || 'Error');
    }
  }
  await api.sendMessage({ chat_id: chatId, text, reply_markup: replyMarkup });
}

export async function showFeatureMenu(chatId, user, messageId = null) {
  const id = positiveUserId(user?.id);
  const beta = id !== null && await betaUser(id);
  const registry = await currentFeatureRegistry();
  const title = featureText(user?.language_code, 'features');
  const buttons = buttonsForFeatures(user, beta, registry);
  await sendScreen(
    chatId,
    title + (beta ? '\n' + featureText(user?.language_code, 'beta') : ''),
    buttons,
    messageId,
  );
}

async function showFeatureDetails(query, feature) {
  const userId = positiveUserId(query?.from?.id);
  const chatId = query?.message?.chat?.id;
  if (!userId || !chatId) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return;
  }
  const locale = query?.from?.language_code;
  const available = await isFeatureAvailable(userId, feature.key);
  if (available) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    const availabilityText = feature.status === 'beta' ? 'beta' : 'released';
    await api.sendMessage({
      chat_id: chatId,
      text: featureText(locale, availabilityText),
      reply_markup: { inline_keyboard: [[{
        text: featureText(locale, 'configure'),
        callback_data: 'r:auto:home',
      }]] },
    });
    return;
  }
  const registered = Boolean(await waitlistEntry(userId, feature.key));
  const text = featureText(locale, feature.nameKey) + '\n\n'
    + featureText(locale, feature.descriptionKey) + '\n\n'
    + featureText(locale, 'comingSoon');
  const buttons = registered
    ? [{ text: featureText(locale, 'registered'), callback_data: 'r:features' }]
    : [{ text: featureText(locale, 'earlyAccess'), callback_data: 'r:feature:signup:' + feature.key }];
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    chatId,
    text,
    [...buttons, { text: featureText(locale, 'features'), callback_data: 'r:features' }],
    query?.message?.message_id || null,
  );
}

async function registerForFeature(query, feature) {
  const userId = positiveUserId(query?.from?.id);
  const chatId = query?.message?.chat?.id;
  if (!userId || !chatId) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return;
  }
  const locale = resolveLanguage(query?.from?.language_code);
  if (feature.status === 'released') {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureText(locale, 'released'),
      show_alert: true,
    });
    return;
  }
  if (feature.status === 'beta' && await betaUser(userId)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureText(locale, 'beta'),
      show_alert: true,
    });
    return;
  }
  const stamp = Math.floor(Date.now() / 1000);
  await db.insert(featureWaitlist).values({
    key: waitlistKey(userId, feature.key),
    userId,
    featureKey: feature.key,
    languageCode: locale,
    status: 'waiting',
    attempts: 0,
    nextAttemptAt: 0,
    leaseUntil: 0,
    notifiedAt: null,
    createdAt: stamp,
    updatedAt: stamp,
  }).onConflictDoNothing({ target: featureWaitlist.key }).run();
  await api.answerCallbackQuery({
    callback_query_id: query.id,
    text: featureText(locale, 'registered'),
    show_alert: true,
  });
  await showFeatureMenu(chatId, query.from, query?.message?.message_id || null);
}

export async function handleFeatureCallback(query) {
  const data = String(query?.data || '');
  if (data === 'r:features') {
    const chat = query?.message?.chat;
    if (chat?.type !== 'private') {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'Open Features in a private chat with the bot.',
        show_alert: true,
      });
      return true;
    }
    await api.answerCallbackQuery({ callback_query_id: query.id });
    await showFeatureMenu(chat.id, query.from, query.message?.message_id || null);
    return true;
  }
  const match = data.match(/^r:feature:(soon|signup):([a-z0-9_]{1,48})$/);
  if (!match) return false;
  const feature = await featureByKey(match[2]);
  if (!feature) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'This feature is no longer available.',
      show_alert: true,
    });
    return true;
  }
  if (query?.message?.chat?.type !== 'private') {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'Open Features in a private chat with the bot.',
      show_alert: true,
    });
    return true;
  }
  if (match[1] === 'soon') await showFeatureDetails(query, feature);
  else await registerForFeature(query, feature);
  return true;
}

async function deliverReleaseNotice(row, now, registry = FEATURE_REGISTRY) {
  const feature = registry.find((item) => item.key === row.featureKey) || null;
  if (!feature || feature.status !== 'released') {
    await db.update(featureWaitlist).set({ status: 'waiting', leaseUntil: 0, updatedAt: now })
      .where(and(eq(featureWaitlist.key, row.key), eq(featureWaitlist.status, 'sending'))).run();
    return;
  }
  const attempts = Number(row.attempts || 0) + 1;
  let status = 'sent';
  let nextAttemptAt = 0;
  let notifiedAt = now;
  try {
    await api.sendMessage({
      chat_id: row.userId,
      text: featureText(row.languageCode, 'releaseNotice'),
      reply_markup: {
        inline_keyboard: [[{
          text: featureText(row.languageCode, 'openFeatures'),
          callback_data: 'r:features',
        }]],
      },
    });
  } catch (error) {
    const normalized = normalizePublishError(error);
    notifiedAt = null;
    if (normalized.code === 'PUBLISH_RATE_LIMITED' && attempts < MAX_RELEASE_ATTEMPTS) {
      status = 'retry';
      nextAttemptAt = now + Math.max(60, Math.min(3600, Number(normalized.retry_after) || 60));
    } else {
      status = isDefinitePublishRejection(error) ? 'failed' : 'uncertain';
    }
    console.warn('Feature release notice not confirmed', row.featureKey, row.userId, status);
  }
  await db.update(featureWaitlist).set({
    status,
    attempts,
    nextAttemptAt,
    leaseUntil: 0,
    notifiedAt,
    updatedAt: now,
  }).where(and(
    eq(featureWaitlist.key, row.key),
    eq(featureWaitlist.status, 'sending'),
  )).run();
}

export async function runFeatureReleaseTick(
  now = Math.floor(Date.now() / 1000),
  registry = null,
) {
  const activeRegistry = registry || await currentFeatureRegistry();
  const released = activeRegistry.filter((feature) => feature.status === 'released');
  if (!released.length) return 0;
  let delivered = 0;
  for (const feature of released) {
    const expiredSends = await db.select().from(featureWaitlist)
      .where(and(
        eq(featureWaitlist.featureKey, feature.key),
        eq(featureWaitlist.status, 'sending'),
        lte(featureWaitlist.leaseUntil, now),
      ))
      .limit(RELEASE_BATCH_SIZE)
      .all();
    for (const row of expiredSends) {
      await db.update(featureWaitlist).set({
        status: 'uncertain',
        leaseUntil: 0,
        notifiedAt: null,
        updatedAt: now,
      }).where(and(
        eq(featureWaitlist.key, row.key),
        eq(featureWaitlist.status, 'sending'),
        lte(featureWaitlist.leaseUntil, now),
      )).run();
    }
    if (delivered >= RELEASE_BATCH_SIZE) break;
    for (const status of ['waiting', 'retry']) {
      if (delivered >= RELEASE_BATCH_SIZE) break;
      const rows = await db.select().from(featureWaitlist)
        .where(and(
          eq(featureWaitlist.featureKey, feature.key),
          eq(featureWaitlist.status, status),
          lte(featureWaitlist.nextAttemptAt, now),
          lte(featureWaitlist.leaseUntil, now),
        ))
        .limit(RELEASE_BATCH_SIZE - delivered)
        .all();
      for (const row of rows) {
        const leaseUntil = now + RELEASE_LEASE_SECONDS;
        const claimed = await db.update(featureWaitlist).set({
          status: 'sending',
          leaseUntil,
          attempts: Number(row.attempts || 0) + 1,
          updatedAt: now,
        }).where(and(
          eq(featureWaitlist.key, row.key),
          eq(featureWaitlist.status, status),
          lte(featureWaitlist.leaseUntil, now),
        )).returning().run();
        if (!claimed?.length) continue;
        await deliverReleaseNotice(
          { ...row, attempts: Number(row.attempts || 0) },
          now,
          activeRegistry,
        );
        delivered += 1;
      }
    }
  }
  return delivered;
}
