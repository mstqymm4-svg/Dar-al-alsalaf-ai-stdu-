# DAR AL TAWHID

مكتبة إسلامية شاملة وعارض كتب PDF متكامل، مبنية باستخدام React وVite وExpress وCapacitor (Android)، مع تكامل خدمات Firebase (Authentication وCloud Firestore وFirebase Storage).

## التشغيل المحلي
```bash
npm install
npm run dev
```

## البناء والفحص
```bash
npm run build
npm run lint
```

## البنية الأساسية
- `src/pages/` — صفحات التطبيق (الرئيسية، المكتبة، تفاصيل الكتاب، قارئ PDF، الفيديوهات، المفضلة، الإعدادات، لوحة الإدارة والمطور).
- `src/components/probook/` — عارض كتب PDF العادي (العرض العمودي والمفرد، البحث، الفهرس، التكبير، الملاحظات والتظليل اليدوي).
- `src/api/appClient.js` — طبقة الاتصال الموحّدة مع Firebase والخادم.
- `src/lib/firebaseStorage.js` — رفع ملفات PDF وحذفها عبر Firebase Storage.
- `server.ts` و`server/` — خادم Express لمسارات OTP، البريد، الفيديوهات، وتوقيع حزم Android.
- `android/` و`capacitor.config.json` — إعدادات تطبيق Android.

## متغيرات البيئة
انظر `.env.example` لمعرفة المتغيرات المطلوبة في الإنتاج (لا تُضِف أي أسرار إلى المستودع).
