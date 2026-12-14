@rem
@rem Copyright 2015 the original author or authors.
@rem Gradle startup script for Windows
@rem

@if "%DEBUG%"=="" @echo off
setlocal

set DIRNAME=%~dp0
if "%DIRNAME%"=="" set DIRNAME=.
set APP_HOME=%DIRNAME%
set WRAPPER_JAR=%APP_HOME%gradle\wrapper\gradle-wrapper.jar

if defined JAVA_HOME (
    set JAVA_EXE=%JAVA_HOME%\bin\java.exe
) else (
    set JAVA_EXE=java.exe
)

if exist "%WRAPPER_JAR%" (
    "%JAVA_EXE%" -Xmx64m -Xms64m "-Dorg.gradle.appname=gradlew" -classpath "%WRAPPER_JAR%" org.gradle.wrapper.GradleWrapperMain %*
    exit /b %ERRORLEVEL%
)

where gradle >nul 2>nul
if %ERRORLEVEL%==0 (
    gradle %*
    exit /b %ERRORLEVEL%
)

echo Downloading Gradle 8.9 distribution...
set DIST_DIR=%USERPROFILE%\.gradle\wrapper\dists\bootstrap-gradle-8.9
if not exist "%DIST_DIR%" mkdir "%DIST_DIR%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$u='https://services.gradle.org/distributions/gradle-8.9-bin.zip'; $z='%DIST_DIR%\gradle.zip'; if (!(Test-Path '%DIST_DIR%\gradle-8.9\bin\gradle.bat')) { Invoke-WebRequest -Uri $u -OutFile $z; Expand-Archive -Path $z -DestinationPath '%DIST_DIR%' -Force; Remove-Item $z }"
"%DIST_DIR%\gradle-8.9\bin\gradle.bat" %*
endlocal
