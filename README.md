# ركض السوق

- `android/` مشروع Android Studio (Kotlin + WebView). اللعبة داخل `android/app/src/main/assets/game/`.
- `game` رابط لنفس مجلد اللعبة (للتجربة في المتصفح: افتح `game/index.html`).
- الاختبارات: `node tests/logic.test.js` و `node tests/browser.test.js` (يحتاج Playwright).

البناء:
    cd android
    ./gradlew assembleDebug
الملف يطلع في `android/app/build/outputs/apk/debug/app-debug.apk`.
