#!/bin/sh

##############################################################################
# Gradle start up script for POSIX generated for M1005-OTG (with CI fallback)
##############################################################################

set -e

APP_HOME=$(cd "$(dirname "$0")" && pwd -P)
WRAPPER_JAR="$APP_HOME/gradle/wrapper/gradle-wrapper.jar"
WRAPPER_PROPS="$APP_HOME/gradle/wrapper/gradle-wrapper.properties"

if [ -n "$JAVA_HOME" ]; then
    JAVACMD="$JAVA_HOME/bin/java"
else
    JAVACMD="java"
fi

if [ ! -x "$JAVACMD" ] && ! command -v "$JAVACMD" >/dev/null 2>&1; then
    echo "ERROR: JAVA_HOME is not set and no 'java' command could be found in your PATH." >&2
    exit 1
fi

if [ -f "$WRAPPER_JAR" ]; then
    exec "$JAVACMD" ${DEFAULT_JVM_OPTS:-"-Xmx64m" "-Xms64m"} \
        -Dorg.gradle.appname="gradlew" \
        -classpath "$WRAPPER_JAR" \
        org.gradle.wrapper.GradleWrapperMain "$@"
fi

# Self-bootstrap Gradle distribution when gradle-wrapper.jar is absent
DIST_URL=$(grep '^distributionUrl=' "$WRAPPER_PROPS" | head -n 1 | cut -d'=' -f2- | sed 's/\\:/:/g')
if [ -z "$DIST_URL" ]; then
    DIST_URL="https://services.gradle.org/distributions/gradle-8.9-bin.zip"
fi

GRADLE_HOME_BASE="${GRADLE_USER_HOME:-$HOME/.gradle}/wrapper/dists/bootstrap-gradle-8.9"
GRADLE_BIN=$(find "$GRADLE_HOME_BASE" -maxdepth 3 -type f -name "gradle" 2>/dev/null | head -n 1 || true)

if [ -z "$GRADLE_BIN" ] || [ ! -x "$GRADLE_BIN" ]; then
    mkdir -p "$GRADLE_HOME_BASE"
    ZIP_FILE="$GRADLE_HOME_BASE/gradle.zip"
    if command -v curl >/dev/null 2>&1; then
        curl -fsSL "$DIST_URL" -o "$ZIP_FILE"
    elif command -v wget >/dev/null 2>&1; then
        wget -qO "$ZIP_FILE" "$DIST_URL"
    else
        echo "ERROR: Neither curl nor wget is available to download $DIST_URL" >&2
        exit 1
    fi
    unzip -q -o "$ZIP_FILE" -d "$GRADLE_HOME_BASE"
    rm -f "$ZIP_FILE"
    GRADLE_BIN=$(find "$GRADLE_HOME_BASE" -maxdepth 3 -type f -name "gradle" | head -n 1)
    chmod +x "$GRADLE_BIN"
fi

exec "$GRADLE_BIN" "$@"
