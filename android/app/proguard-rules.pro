# Capacitor & WebView ProGuard Keep Rules for DAR AL TAWHID
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,SourceFile,LineNumberTable

# Preserve Capacitor core, bridge, and plugins
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @android.webkit.JavascriptInterface <methods>;
}

# Preserve app MainActivity and WebView interfaces
-keep class com.daraltawhid.app.** { *; }
