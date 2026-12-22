# بناء تطبيق DAR AL TAWHID كملف AAB

## 1) انشر السيرفر أولًا
التطبيق يحتاج سيرفر لإرسال رمز OTP وخدمات البريد والفيديو. انشر `server.ts` على استضافة Node (مثل Google Cloud Run) بالأمر:

```bash
NODE_ENV=production node server.ts
```

وأضف متغيرات البيئة المطلوبة في الاستضافة (راجع `.env.example` ولا تضع أي أسرار داخل التطبيق أبدًا):
- `SMTP_USER` و`SMTP_PASS` و`CONTACT_EMAIL`
- `OTP_SECRET` و`SESSION_SECRET` و`DEV_PANEL_PASSWORD`
- `ALLOWED_ORIGINS=https://موقعك`

## 2) أنشئ مفتاح التوقيع (مرة واحدة فقط)
```bash
keytool -genkey -v -keystore release.keystore -alias daraltawhid -keyalg RSA -keysize 2048 -validity 10000
```
احفظ الملف وكلمة المرور في مكان آمن. إن ضاع لن تستطيع تحديث التطبيق على Google Play.
لا ترفع الملف إلى GitHub.

## 3) الطريقة أ: البناء التلقائي عبر GitHub Actions
في المستودع: Settings > Secrets and variables > Actions

**Secrets:**
- `KEYSTORE_BASE64`: ناتج الأمر `base64 -w0 release.keystore`
- `KEYSTORE_PASSWORD`
- `KEY_ALIAS`
- `KEY_PASSWORD`

**Variables:**
- `VITE_API_BASE_URL`: رابط السيرفر، بدون `/` في آخره

ثم Actions > Build signed AAB > Run workflow، وحمّل الملف من Artifacts.

## 3) الطريقة ب: على جهازك (Android Studio)
```bash
npm install
# ضع القيم في ملف .env.production ثم:
npm run build
npx cap sync android
npx cap open android
```
ثم Build > Generate Signed Bundle / APK > Android App Bundle.

## قبل كل تحديث جديد
ارفع `versionCode` (و`versionName`) في `android/app/build.gradle`.

## قبل أول رفع على Google Play
معرّف التطبيق الحالي `com.daraltawhid.app` (في `capacitor.config.json` و`android/app/build.gradle`).
غيّره الآن إن أردت معرّفًا آخر، فلا يمكن تغييره بعد النشر.
