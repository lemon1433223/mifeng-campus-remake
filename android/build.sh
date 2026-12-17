#!/usr/bin/env bash
# 构建未签名 APK，不读取或生成签名密钥。
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "$0")/.." && pwd)"
APP="$ROOT/android"
BUILD="$APP/build"
OUT="$ROOT/dist"
SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
BT="${ANDROID_BUILD_TOOLS_DIR:-${SDK:+$SDK/build-tools/34.0.0}}"
PLATFORM="${ANDROID_PLATFORM_JAR:-${SDK:+$SDK/platforms/android-34/android.jar}}"

fail() { printf '%s\n' "$*" >&2; exit 1; }
resolve_program() {
  local path="$1"
  if [[ -x "$path" ]]; then printf '%s\n' "$path"
  elif [[ -x "$path.exe" ]]; then printf '%s\n' "$path.exe"
  else command -v -- "$path" || fail "找不到程序：$path"
  fi
}

[[ -n "$BT" && -f "$BT/lib/d8.jar" ]] || fail "未找到 Build Tools；请设置 ANDROID_SDK_ROOT 或 ANDROID_BUILD_TOOLS_DIR。"
[[ -f "$PLATFORM" ]] || fail "未找到 Android 34 的 android.jar；请设置 ANDROID_SDK_ROOT 或 ANDROID_PLATFORM_JAR。"
[[ -f "$ROOT/www/schedule.json" && -f "$ROOT/www/index.html" ]] || fail "缺少 www 下的课表文件或页面。"
AAPT2="$(resolve_program "$BT/aapt2")"
ZIPALIGN="$(resolve_program "$BT/zipalign")"
JAVA="$(resolve_program "${JAVA_HOME:+$JAVA_HOME/bin/}java")"
JAVAC="$(resolve_program "${JAVA_HOME:+$JAVA_HOME/bin/}javac")"
if [[ -n "${PYTHON:-}" ]]; then
  PYTHON_BIN="$(resolve_program "$PYTHON")"
elif command -v python3 >/dev/null 2>&1; then
  PYTHON_BIN="$(command -v python3)"
else
  PYTHON_BIN="$(resolve_program python)"
fi
"$JAVAC" -version
"$PYTHON_BIN" --version

mkdir -p "$BUILD" "$OUT"
STAGE="$(mktemp -d "$BUILD/run.XXXXXXXX")"
# 只清理此进程创建的构建中间目录。
trap 'rm -rf -- "$STAGE"' EXIT
mkdir -p "$STAGE/assets/www/js" "$STAGE/assets/www/icons" "$STAGE/gen" "$STAGE/classes" "$STAGE/dex"
# 明确列出运行时资源，不打包备份或本地配置文件。
cp -- "$ROOT/www/"{index.html,style.css,manifest.webmanifest,schedule.json} "$STAGE/assets/www/"
cp -- "$ROOT/www/js/"{api,icons,main,platform,prefs,progress,settings,store,theme,week}.js "$STAGE/assets/www/js/"
cp -- "$ROOT/www/icons/"{icon-192,icon-512}.png "$STAGE/assets/www/icons/"

"$AAPT2" compile --dir "$APP/res" -o "$STAGE/res.zip"
"$AAPT2" link -o "$STAGE/base.apk" -I "$PLATFORM" --manifest "$APP/AndroidManifest.xml" \
  -A "$STAGE/assets" --java "$STAGE/gen" "$STAGE/res.zip"
"$JAVAC" -encoding UTF-8 -source 8 -target 8 -Xlint:-options -bootclasspath "$PLATFORM" \
  -d "$STAGE/classes" "$APP/src/app/local/timetable/MainActivity.java" "$STAGE/gen/app/local/timetable/R.java"

"$PYTHON_BIN" - "$STAGE/classes" "$STAGE/classes.jar" <<'PY'
from pathlib import Path
from sys import argv
from zipfile import ZipFile, ZIP_DEFLATED

classes = Path(argv[1])
with ZipFile(argv[2], "w", ZIP_DEFLATED) as archive:
    for file in sorted(classes.rglob("*.class")):
        archive.write(file, file.relative_to(classes).as_posix())
PY
"$JAVA" -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 24 \
  --lib "$PLATFORM" --output "$STAGE/dex" "$STAGE/classes.jar"

"$PYTHON_BIN" - "$STAGE/base.apk" "$STAGE/dex/classes.dex" <<'PY'
from sys import argv
from zipfile import ZipFile, ZIP_STORED

with ZipFile(argv[1], "a", ZIP_STORED) as archive:
    archive.write(argv[2], "classes.dex")
PY
"$ZIPALIGN" -f -p 4 "$STAGE/base.apk" "$STAGE/timetable-unsigned.apk"
"$ZIPALIGN" -c -p 4 "$STAGE/timetable-unsigned.apk"
mv -f -- "$STAGE/timetable-unsigned.apk" "$OUT/timetable-unsigned.apk"
printf '构建完成：%s\n' "$OUT/timetable-unsigned.apk"
