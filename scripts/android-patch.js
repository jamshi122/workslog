// Runs in the GitHub build, after the Android project is created.
// 1) camera permission (photo attachments)  2) higher version number every build
// 3) signs every build with the same key so a new APK installs over the old one and keeps the data.
const fs = require("fs");

const mp = "android/app/src/main/AndroidManifest.xml";
let x = fs.readFileSync(mp, "utf8");
if (!x.includes("android.permission.CAMERA")) {
  x = x.replace("<application",
    '<uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />\n\n    <application');
  fs.writeFileSync(mp, x);
}

const gp = "android/app/build.gradle";
let g = fs.readFileSync(gp, "utf8");
const run = process.env.RUN_NUMBER || "1";
g = g.replace(/versionCode\s+\d+/, "versionCode " + run).replace(/versionName\s+"[^"]*"/, 'versionName "1.' + run + '"');

const b64 = (process.env.KEYSTORE_B64 || "").replace(/\s+/g, "");
if (b64) {
  fs.writeFileSync("workslog.keystore", Buffer.from(b64, "base64"));
  if (!g.includes("workslog.keystore")) {
    g = g.replace(/android\s*\{/, m => m + `
    signingConfigs {
        debug {
            storeFile file("../../workslog.keystore")
            storePassword "workslog"
            keyAlias "workslog"
            keyPassword "workslog"
        }
    }`);
  }
  console.log("Signing with the fixed key (updates will install over older versions).");
} else {
  console.log("WARNING: the KEYSTORE_B64 secret is missing. This APK gets a temporary key, so it cannot be installed over an older one (uninstall first, and back up your data).");
}
fs.writeFileSync(gp, g);
console.log("versionCode " + run);
