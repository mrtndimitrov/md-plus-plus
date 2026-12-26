// Runs the Android project's Gradle (android/gradlew) with Java 21 and the
// Android SDK, without changing anything system-wide: JAVA_HOME and
// ANDROID_HOME are used when set, otherwise the copies in
// %LOCALAPPDATA%\Android (jdk-21, Sdk), where Android Studio keeps its SDK.
// Usage: node scripts/gradle.mjs <tasks...>   e.g. assembleDebug
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const MOBILE = path.resolve(import.meta.dirname, '..');
const ANDROID = path.join(MOBILE, 'android');
const local = process.env.LOCALAPPDATA ?? '';

const javaHome = process.env.MDPP_JAVA_HOME || path.join(local, 'Android', 'jdk-21');
const androidHome = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(local, 'Android', 'Sdk');
for (const [name, dir] of [['Java 21', javaHome], ['Android SDK', androidHome]]) {
  if (!fs.existsSync(dir)) {
    console.error(`${name} not found at ${dir}.`);
    process.exit(1);
  }
}

// Gradle reads the SDK's place from local.properties (not checked in).
fs.writeFileSync(path.join(ANDROID, 'local.properties'), `sdk.dir=${androidHome.replace(/\\/g, '\\\\').replace(/:/g, '\\:')}\n`);

const gradlew = path.join(ANDROID, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
const result = spawnSync(gradlew, process.argv.slice(2), {
  cwd: ANDROID,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, JAVA_HOME: javaHome, ANDROID_HOME: androidHome },
});
process.exit(result.status ?? 1);
