import { useEffect, useRef } from "react";
import { DEV_EXTRA_PHRASES, DEV_DYNAMIC_PATTERNS } from "@/lib/i18n-dev-phrases";

// Curated 6-language phrase dictionary for internal Developer Panel sub-tabs
// Keys are Arabic UI phrases; values map [en, fr, ur, hi, tr]
const BASE_PHRASES = {
  // Common actions & buttons
  "حفظ": ["Save", "Enregistrer", "محفوظ کریں", "सहेजें", "Kaydet"],
  "حفظ التغييرات": ["Save Changes", "Enregistrer", "تبدیلیاں محفوظ کریں", "बदलाव सहेजें", "Değişiklikleri Kaydet"],
  "حفظ الإعدادات": ["Save Settings", "Enregistrer les paramètres", "ترتیبات محفوظ کریں", "सेटिंग्स सहेजें", "Ayarları Kaydet"],
  "تم الحفظ!": ["Saved!", "Enregistré !", "محفوظ ہو گیا!", "सहेजा गया!", "Kaydedildi!"],
  "تم الحفظ ✓": ["Saved ✓", "Enregistré ✓", "محفوظ ہو گیا ✓", "सहेजा गया ✓", "Kaydedildi ✓"],
  "جاري الحفظ...": ["Saving...", "Enregistrement...", "محفوظ ہو رہا ہے...", "सहेजा जा रहा है...", "Kaydediliyor..."],
  "إلغاء": ["Cancel", "Annuler", "منسوخ", "रद्द करें", "İptal"],
  "تأكيد": ["Confirm", "Confirmer", "تصدیق", "पुष्टि करें", "Onayla"],
  "تأكيد الحذف": ["Confirm Delete", "Confirmer la suppression", "حذف کی تصدیق", "हटाने की पुष्टि", "Silmeyi Onayla"],
  "حذف": ["Delete", "Supprimer", "حذف کریں", "हटाएं", "Sil"],
  "تعديل": ["Edit", "Modifier", "ترمیم", "संपादित करें", "Düzenle"],
  "إضافة": ["Add", "Ajouter", "شامل کریں", "जोड़ें", "Ekle"],
  "رفع": ["Upload", "Importer", "اپ لوڈ", "अपलोड", "Yükle"],
  "جاري الرفع...": ["Uploading...", "Importation...", "اپ لوڈ ہو رہا ہے...", "अपलोड हो रहा है...", "Yükleniyor..."],
  "جارٍ الرفع...": ["Uploading...", "Importation...", "اپ لوڈ ہو رہا ہے...", "अपलोड हो रहा है...", "Yükleniyor..."],
  "تحديث": ["Refresh", "Actualiser", "ریفریش", "ताज़ा करें", "Yenile"],
  "استعادة": ["Restore", "Restaurer", "بحال کریں", "पुनर्स्थापित करें", "Geri Yükle"],
  "إعادة ضبط": ["Reset", "Réinitialiser", "ری سیٹ", "रीसेट", "Sıfırla"],
  "إعادة ضبط الافتراضي": ["Reset to Default", "Réinitialiser par défaut", "بنیادی بحال کریں", "डिफ़ॉल्ट रीसेट करें", "Varsayılana Sıfırla"],
  "معاينة": ["Preview", "Aperçu", "پیش نظارہ", "पूर्वावलोकन", "Önizleme"],
  "معاينة مباشرة": ["Live Preview", "Aperçu en direct", "لائیو پیش نظارہ", "लाइव पूर्वावलोकन", "Canlı Önizleme"],
  "بحث...": ["Search...", "Rechercher...", "تلاش...", "खोजें...", "Ara..."],
  "جاري التحميل...": ["Loading...", "Chargement...", "لوڈ ہو رہا ہے...", "लोड हो रहा है...", "Yükleniyor..."],
  "لا توجد نتائج": ["No results", "Aucun résultat", "کوئی نتیجہ نہیں", "कोई परिणाम नहीं", "Sonuç yok"],
  "تحديد الكل": ["Select All", "Tout sélectionner", "سب منتخب کریں", "सभी चुनें", "Tümünü Seç"],
  "إلغاء التحديد": ["Deselect All", "Tout désélectionner", "انتخاب ختم کریں", "चयन हटाएं", "Seçimi Kaldır"],
  "تصدير": ["Export", "Exporter", "برآمد کریں", "निर्यात करें", "Dışa Aktar"],
  "استيراد": ["Import", "Importer", "درآمد کریں", "आयात करें", "İçe Aktar"],
  "تطبيق": ["Apply", "Appliquer", "لاگو کریں", "लागू करें", "Uygula"],
  "تشغيل": ["Run", "Exécuter", "چلائیں", "चलाएं", "Çalıştır"],
  "إغلاق": ["Close", "Fermer", "بند کریں", "बंद करें", "Kapat"],
  "الكل": ["All", "Tout", "سب", "सभी", "Tümü"],
  "افتراضي": ["Default", "Par défaut", "بنیادی", "डिफ़ॉल्ट", "Varsayılan"],
  "مميز": ["Featured", "En vedette", "نمایاں", "विशेष", "Öne Çıkan"],
  "⭐ مميز": ["⭐ Featured", "⭐ En vedette", "⭐ نمایاں", "⭐ विशेष", "⭐ Öne Çıkan"],
  "مسودة": ["Draft", "Brouillon", "مسودہ", "ड्राफ़्ट", "Taslak"],
  "مخفي": ["Hidden", "Masqué", "پوشیدہ", "छिपा हुआ", "Gizli"],
  "جديد": ["New", "Nouveau", "نیا", "नया", "Yeni"],
  "نشط": ["Active", "Actif", "فعال", "सक्रिय", "Aktif"],
  "مفعّل": ["Enabled", "Activé", "فعال", "सक्षम", "Etkin"],
  "معطّل": ["Disabled", "Désactivé", "غیر فعال", "अक्षम", "Devre Dışı"],

  // Books, Videos, Channels, Users
  "الكتب": ["Books", "Livres", "کتب", "पुस्तकें", "Kitaplar"],
  "إدارة الكتب": ["Book Management", "Gestion des livres", "کتب کا انتظام", "पुस्तक प्रबंधन", "Kitap Yönetimi"],
  "إضافة كتاب": ["Add Book", "Ajouter un livre", "کتاب شامل کریں", "पुस्तक जोड़ें", "Kitap Ekle"],
  "ملف PDF": ["PDF File", "Fichier PDF", "PDF فائل", "PDF फ़ाइल", "PDF Dosyası"],
  "التصنيف": ["Category", "Catégorie", "زمرہ", "श्रेणी", "Kategori"],
  "الوصف": ["Description", "Description", "تفصیل", "विवरण", "Açıklama"],
  "الفيديوهات": ["Videos", "Vidéos", "ویڈیوز", "वीडियो", "Videolar"],
  "إدارة الفيديوهات": ["Video Management", "Gestion des vidéos", "ویڈیوز کا انتظام", "वीडियो प्रबंधन", "Video Yönetimi"],
  "إضافة فيديو": ["Add Video", "Ajouter une vidéo", "ویڈیو شامل کریں", "वीडियो जोड़ें", "Video Ekle"],
  "القنوات": ["Channels", "Chaînes", "چینلز", "चैनल", "Kanallar"],
  "إضافة قناة": ["Add Channel", "Ajouter une chaîne", "چینل شامل کریں", "चैनल जोड़ें", "Kanal Ekle"],
  "اسم القناة": ["Channel Name", "Nom de la chaîne", "چینل کا نام", "चैनल का नाम", "Kanal Adı"],
  "رابط القناة": ["Channel URL", "Lien de la chaîne", "چینل لنک", "चैनल लिंक", "Kanal Bağlantısı"],
  "القناة المرتبطة": ["Linked Channel", "Chaîne associée", "منسلک چینل", "लिंक किया गया चैनल", "Bağlı Kanal"],
  "اختر قناة": ["Select Channel", "Choisir une chaîne", "چینل منتخب کریں", "चैनल चुनें", "Kanal Seç"],
  "لا توجد قنوات بعد": ["No channels yet", "Aucune chaîne", "ابھی کوئی چینل نہیں", "अभी कोई चैनल नहीं", "Henüz kanal yok"],
  "المفضلة": ["Favorites", "Favoris", "پسندیدہ", "पसंदीदा", "Favoriler"],
  "المستخدمون": ["Users", "Utilisateurs", "صارفین", "उपयोगकर्ता", "Kullanıcılar"],
  "إدارة المستخدمين": ["User Management", "Gestion des utilisateurs", "صارفین کا انتظام", "उपयोगकर्ता प्रबंधन", "Kullanıcı Yönetimi"],
  "ترتيب الظهور": ["Display Order", "Ordre d'affichage", "ترتیب", "प्रदर्शन क्रम", "Görüntüleme Sırası"],
  "قنوات التواصل": ["Social Channels", "Réseaux sociaux", "سوشل چینلز", "सोशल चैनल", "Sosyal Kanallar"],
  "إدارة صفحة التواصل": ["Contact Page Settings", "Paramètres de contact", "رابطہ صفحہ ترتیبات", "संपर्क पृष्ठ सेटिंग्स", "İletişim Sayfası Ayarları"],
  "استيراد المقاطع من القناة تلقائياً": ["Auto-Import Videos from Channel", "Importer les vidéos de la chaîne", "چینل سے ویڈیوز خودکار درآمد کریں", "चैनल से वीडियो स्वतः आयात करें", "Kanaldan Videoları Otomatik İçe Aktar"],
  "مضاف مسبقاً": ["Already added", "Déjà ajouté", "پہلے سے شامل", "पहले से जोड़ा गया", "Zaten ekli"],

  // Design, Theme, Colors, Fonts, Backgrounds, Branding, Navigation
  "إدارة الخطوط": ["Font Management", "Gestion des polices", "فونٹس کا انتظام", "फ़ॉन्ट प्रबंधन", "Yazı Tipi Yönetimi"],
  "الألوان والثيمات": ["Colors & Themes", "Couleurs et thèmes", "رنگ اور تھیمز", "रंग और थीम", "Renkler ve Temalar"],
  "نظام الثيمات": ["Theme System", "Système de thèmes", "تھیم سسٹم", "थीम सिस्टम", "Tema Sistemi"],
  "الوضع الليلي": ["Dark Mode", "Mode sombre", "نائٹ موڈ", "डार्क मोड", "Karanlık Mod"],
  "الوضع النهاري": ["Light Mode", "Mode clair", "روشن موڈ", "लाइट मोड", "Açık Mod"],
  "تلقائي حسب الجهاز": ["Auto (System)", "Automatique (Système)", "خودکار (سسٹم)", "स्वतः (सिस्टम)", "Otomatik (Sistem)"],
  "اللون": ["Color", "Couleur", "رنگ", "रंग", "Renk"],
  "النوع": ["Type", "Type", "نوعیت", "प्रकार", "Tür"],
  "الملف": ["File", "Fichier", "فائل", "फ़ाइल", "Dosya"],
  "فيديو": ["Video", "Vidéo", "ویڈیو", "वीडियो", "Video"],
  "الشفافية": ["Opacity", "Opacité", "شفافیت", "अपारदर्शिता", "Opaklık"],
  "الضبابية": ["Blur", "Flou", "دھندلاپن", "धुंधलापन", "Bulanıklık"],
  "السطوع": ["Brightness", "Luminosité", "چمک", "चमक", "Parlaklık"],
  "التباين": ["Contrast", "Contraste", "تضاد", "कंट्रास्ट", "Kontrast"],
  "التشبع": ["Saturation", "Saturation", "رنگ کی گہرائی", "सैचुरेशन", "Doygunluk"],
  "اسم التطبيق": ["App Name", "Nom de l'application", "ایپ کا نام", "ऐप का नाम", "Uygulama Adı"],
  "العنوان الرئيسي": ["Main Title", "Titre principal", "بنیادی عنوان", "मुख्य शीर्षक", "Ana Başlık"],
  "العنوان الفرعي": ["Subtitle", "Sous-titre", "ذیلی عنوان", "उपशीर्षक", "Alt Başlık"],
  "نص الزر": ["Button Text", "Texte du bouton", "بٹن کا متن", "बटन टेक्स्ट", "Düğme Metni"],
  "رابط الزر": ["Button Link", "Lien du bouton", "بٹن لنک", "बटन लिंक", "Düğme Bağlantısı"],
  "اتركه فارغاً للافتراضي": ["Leave blank for default", "Laisser vide par défaut", "بنیادی کے لیے خالی چھوڑیں", "डिफ़ॉल्ट के लिए खाली छोड़ें", "Varsayılan için boş bırakın"],
  "إدارة الخلفيات": ["Background Manager", "Gestion des fonds", "پسِ منظر کا انتظام", "बैकग्राउंड प्रबंधन", "Arka Plan Yönetimi"],
  "مكتبة الخلفيات": ["Background Library", "Bibliothèque de fonds", "پسِ منظر لائبریری", "बैकग्राउंड लाइब्रेरी", "Arka Plan Kütüphanesi"],
  "ملء الشاشة": ["Fullscreen", "Plein écran", "فل اسکرین", "फ़ुलस्क्रीन", "Tam Ekran"],
  "إضافة صورة": ["Add Image", "Ajouter une image", "تصویر شامل کریں", "चित्र जोड़ें", "Görsel Ekle"],
  "نصوص البانر": ["Banner Texts", "Textes de bannière", "بینر متن", "बैनर टेक्स्ट", "Banner Metinleri"],
  "إعدادات الفيديو": ["Video Settings", "Paramètres vidéo", "ویڈیو ترتیبات", "वीडियो सेटिंग्स", "Video Ayarları"],
  "تأثير الانتقال": ["Transition Effect", "Effet de transition", "منتقلی اثر", "संक्रमण प्रभाव", "Geçiş Efekti"],
  "تدرج متحرك": ["Animated Gradient", "Dégradé animé", "متحرک گریڈینٹ", "एनिमेटेड ग्रेडिएंट", "Hareketli Gradyan"],
  "صورة ثابتة": ["Static Image", "Image fixe", "ساکن تصویر", "स्थिर चित्र", "Sabit Görsel"],
  "GIF متحرك": ["Animated GIF", "GIF animé", "متحرک GIF", "एनिमेटेड GIF", "Hareketli GIF"],
  "شرائح": ["Slideshow", "Diaporama", "سلائیڈ شو", "स्लाइडशो", "Slayt Gösterisi"],
  "تكرار تلقائي": ["Auto Loop", "Boucle auto", "خودکار تکرار", "ऑटो लूप", "Otomatik Döngü"],
  "كتم الصوت": ["Mute", "Muet", "خاموش", "म्यूट", "Sessiz"],
  "جزيئات": ["Particles", "Particules", "ذرات", "कण", "Parçacıklar"],
  "نجوم": ["Stars", "Étoiles", "ستارے", "तारे", "Yıldızlar"],
  "ثلج": ["Snow", "Neige", "برف", "बर्फ़", "Kar"],
  "مطر": ["Rain", "Pluie", "بارش", "बारिश", "Yağmur"],
  "فقاعات": ["Bubbles", "Bulles", "بلبلے", "बुलबुले", "Baloncuklar"],
  "موجات": ["Waves", "Vagues", "لہریں", "लहरें", "Dalgalar"],
  "أشكال طائرة": ["Floating Shapes", "Formes flottantes", "تیرتی شکلیں", "तैरते आकार", "Yüzen Şekiller"],
  "نمط إسلامي": ["Islamic Pattern", "Motif islamique", "اسلامی نقش", "इस्लामी पैटर्न", "İslami Desen"],
  "توهج": ["Glow", "Lueur", "چمک", "चमक", "Parıltı"],
  "أخضر إسلامي": ["Islamic Green", "Vert islamique", "اسلامی سبز", "इस्लामी हरा", "İslami Yeşil"],
  "HTML مخصص": ["Custom HTML", "HTML personnalisé", "کسٹم HTML", "कस्टम HTML", "Özel HTML"],
  "البطاقات والمكونات": ["Cards & Components", "Cartes et composants", "کارڈز اور اجزاء", "कार्ड और घटक", "Kartlar ve Bileşenler"],
  "تصميم التطبيق": ["App Design", "Design de l'app", "ایپ ڈیزائن", "ऐप डिज़ाइन", "Uygulama Tasarımı"],
  "إدارة التنقل": ["Navigation Manager", "Gestion de navigation", "نیویگیشن", "नेविगेशन प्रबंधन", "Gezinme Yönetimi"],
  "الشعار والهوية": ["Logo & Branding", "Logo et identité", "لوگو اور شناخت", "लोगो और पहचान", "Logo ve Kimlik"],
  "زر المطور في شريط التنقل": ["Developer Button in Navbar", "Bouton développeur dans la barre", "نیو بار میں ڈویلپر بٹن", "नेवबार में डेवलपर बटन", "Gezinme Çubuğunda Geliştirici Düğmesi"],

  // System, Storage, Backup, Logs, Security, Performance, Offline, Maintenance, Testing
  "إدارة التخزين": ["Storage Management", "Gestion du stockage", "اسٹوریج کا انتظام", "स्टोरेज प्रबंधन", "Depolama Yönetimi"],
  "النسخ الاحتياطي": ["Backup", "Sauvegarde", "بیک اپ", "बैकअप", "Yedekleme"],
  "سجلات النشاط": ["Activity Logs", "Journaux d'activité", "سرگرمی لاگز", "गतिविधि लॉग", "Etkinlik Günlükleri"],
  "مركز الأمان": ["Security Center", "Centre de sécurité", "سیکیورٹی سینٹر", "सुरक्षा केंद्र", "Güvenlik Merkezi"],
  "مركز الأداء": ["Performance Center", "Centre de performances", "کارکردگی مرکز", "प्रदर्शन केंद्र", "Performans Merkezi"],
  "إعدادات النظام": ["System Settings", "Paramètres système", "سسٹم ترتیبات", "सिस्टम सेटिंग्स", "Sistem Ayarları"],
  "إدارة وضع عدم الاتصال": ["Offline Mode Manager", "Gestion hors ligne", "آف لائن موڈ", "ऑफ़लाइन मोड प्रबंधन", "Çevrimdışı Mod Yönetimi"],
  "أدوات الصيانة": ["Maintenance Tools", "Outils de maintenance", "مرمت کے ٹولز", "रखरखाव टूल्स", "Bakım Araçları"],
  "أدوات الاختبار": ["Testing Tools", "Outils de test", "ٹیسٹنگ ٹولز", "परीक्षण टूल्स", "Test Araçları"],
  "تم جلب البيانات تلقائياً": ["Data fetched automatically", "Données récupérées automatiquement", "ڈیٹا خودکار حاصل ہو گیا", "डेटा स्वतः प्राप्त हुआ", "Veriler otomatik alındı"],
};

const PHRASES = { ...BASE_PHRASES, ...DEV_EXTRA_PHRASES };
const LANG_INDEX = { en: 0, fr: 1, ur: 2, hi: 3, tr: 4 };
const PORTAL_SELECTOR = '[role="dialog"], [role="listbox"], [role="menu"], [data-radix-popper-content-wrapper], [data-sonner-toaster]';

function lookupPhrase(trimmed, idx) {
  if (!trimmed || !/[\u0600-\u06FF]/.test(trimmed)) return null;

  // 1. Exact phrase match
  if (PHRASES[trimmed]?.[idx]) return PHRASES[trimmed][idx];

  // 2. Dynamic pattern match (numbers, interpolated names, counts)
  for (const pat of DEV_DYNAMIC_PATTERNS) {
    const m = trimmed.match(pat.re);
    if (m) {
      const out = pat.fn(m, idx);
      if (out) return out;
    }
  }

  // 3. Trailing punctuation / markers (:, *, !, ✓, ...)
  const trailMatch = trimmed.match(/^(.*?)(\s*[:*!✓…]+|\.\.\.)$/);
  if (trailMatch) {
    const base = trailMatch[1].trim();
    const suffix = trailMatch[2];
    if (PHRASES[base]?.[idx]) return PHRASES[base][idx] + suffix;
  }

  // 4. Leading emoji or symbol + space (e.g. "⭐ مميز" or "• النص")
  const leadSym = trimmed.match(/^([^\u0600-\u06FFA-Za-z0-9\s]+\s+)(.+)$/);
  if (leadSym) {
    const sub = lookupPhrase(leadSym[2].trim(), idx);
    if (sub) return leadSym[1] + sub;
  }

  // 5. Compound strings separated by " · ", " — ", or " / "
  for (const sep of [" · ", " — ", " / "]) {
    if (trimmed.includes(sep)) {
      const parts = trimmed.split(sep);
      let changed = false;
      const mapped = parts.map((p) => {
        const res = lookupPhrase(p.trim(), idx);
        if (res) {
          changed = true;
          return res;
        }
        return p.trim();
      });
      if (changed) return mapped.join(sep);
    }
  }

  return null;
}

function translateText(raw, lang) {
  if (!raw || lang === "ar") return raw;
  const idx = LANG_INDEX[lang];
  if (idx === undefined) return raw;
  const trimmed = raw.trim();
  if (!trimmed || !/[\u0600-\u06FF]/.test(trimmed)) return raw;

  const translated = lookupPhrase(trimmed, idx);
  if (translated) {
    const lead = raw.match(/^\s*/)?.[0] || "";
    const trail = raw.match(/\s*$/)?.[0] || "";
    return lead + translated + trail;
  }
  return raw;
}

export default function DevAutoTranslate({ lang, children }) {
  const containerRef = useRef(null);
  const originalTextMap = useRef(new WeakMap());
  const originalAttrMap = useRef(new WeakMap());

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const processNode = (node) => {
      if (!node) return;
      if (node.nodeType === Node.TEXT_NODE) {
        const parentTag = node.parentElement?.tagName;
        if (
          parentTag === "SCRIPT" ||
          parentTag === "STYLE" ||
          parentTag === "CODE" ||
          parentTag === "PRE" ||
          parentTag === "TEXTAREA"
        ) {
          return;
        }
        const current = node.nodeValue || "";
        let orig = originalTextMap.current.get(node);
        if (orig === undefined) {
          if (!/[\u0600-\u06FF]/.test(current)) return;
          orig = current;
          originalTextMap.current.set(node, orig);
        }
        const nextVal = lang === "ar" ? orig : translateText(orig, lang);
        if (node.nodeValue !== nextVal) {
          node.nodeValue = nextVal;
        }
        return;
      }

      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = /** @type {HTMLElement} */ (node);
        for (const attr of ["placeholder", "title", "aria-label"]) {
          const val = el.getAttribute(attr);
          if (val !== null) {
            let store = originalAttrMap.current.get(el);
            if (!store) {
              store = {};
              originalAttrMap.current.set(el, store);
            }
            if (store[attr] === undefined && /[\u0600-\u06FF]/.test(val)) {
              store[attr] = val;
            }
            if (store[attr] !== undefined) {
              const nextAttr =
                lang === "ar" ? store[attr] : translateText(store[attr], lang);
              if (val !== nextAttr) {
                el.setAttribute(attr, nextAttr);
              }
            }
          }
        }
        for (const child of el.childNodes) {
          processNode(child);
        }
      }
    };

    const processAll = () => {
      processNode(root);
      // Also translate Radix portals (Dialogs, Selects, Popovers) and Sonner toasts mounted in document.body
      document.querySelectorAll(PORTAL_SELECTOR).forEach((portal) => {
        if (!root.contains(portal)) {
          processNode(portal);
        }
      });
    };

    processAll();

    if (lang === "ar") return;

    let rafId = null;
    const schedule = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(processAll);
    };

    const observer = new MutationObserver(schedule);
    observer.observe(root, { childList: true, subtree: true, characterData: true });

    const bodyObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (
          m.target instanceof Element &&
          (m.target === document.body || m.target.closest(PORTAL_SELECTOR))
        ) {
          schedule();
          return;
        }
      }
    });
    bodyObserver.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      bodyObserver.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [lang]);

  return <div ref={containerRef}>{children}</div>;
}
