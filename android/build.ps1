# 从本机 JDK 与 Android 35 SDK 构建离线安装包。签名材料仅留在本地。
param([switch]$Admin, [string]$AdminHost = '')
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
$java = Join-Path $env:JAVA_HOME 'bin'
$tools = (Resolve-Path '.toolchain/android-15').Path
$platform = (Resolve-Path '.toolchain/android-35/android.jar').Path
# 分离两套资源、字节码和输出路径，避免刷题包中包含管理界面。
$src = 'android'
$out = 'android/out'
$name = 'StudyFlow'
$sources = @('android/Main.java','android/UpdateProvider.java')
if ($Admin) {
    $src = 'android/admin'
    $out = 'android/out/admin'
    $name = 'StudyFlow-Admin'
    $sources = @('android/admin/Main.java')
}
$apk = "dist/$name.apk"
function Invoke-BuildTool([string]$tool, [string[]]$params) {
    & $tool @params
    if ($LASTEXITCODE -ne 0) { throw "$tool failed" }
}
New-Item -ItemType Directory -Force -Path "$out/classes","$out/assets",'.signing' | Out-Null
if ($Admin) {
    Invoke-BuildTool 'node' @('cloud/pack.mjs')
    $html = [IO.File]::ReadAllText((Resolve-Path "dist/$name.html"))
    $url = [System.Net.WebUtility]::HtmlEncode($AdminHost)
    $html = $html.Replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" /><meta name="admin-host" content="' + $url + '"/>')
    [IO.File]::WriteAllText((Join-Path (Resolve-Path "$out/assets") "$name.html"), $html)
} else {
    Copy-Item -LiteralPath dist/StudyFlow.html -Destination "$out/assets/StudyFlow.html"
}
Invoke-BuildTool "$tools/aapt2.exe" @('compile','--dir',"$src/res",'-o',"$out/res.zip")
Invoke-BuildTool "$tools/aapt2.exe" @('link','-o',"$out/base.apk",'-I',$platform,'--manifest',"$src/AndroidManifest.xml",'-A',"$out/assets","$out/res.zip")
Invoke-BuildTool "$java/javac.exe" (@('-encoding','UTF-8','-source','8','-target','8','-bootclasspath',"$platform;$tools/core-lambda-stubs.jar",'-d',"$out/classes") + $sources)
Invoke-BuildTool "$java/jar.exe" @('cf',"$out/app.jar",'-C',"$out/classes",'.')
Invoke-BuildTool "$java/java.exe" @('-cp',"$tools/lib/d8.jar",'com.android.tools.r8.D8','--lib',$platform,'--min-api','26','--output',$out,"$out/app.jar")
Invoke-BuildTool "$java/jar.exe" @('uf',"$out/base.apk",'-C',$out,'classes.dex')
Invoke-BuildTool "$tools/zipalign.exe" @('-f','4',"$out/base.apk","$out/aligned.apk")
$key = '.signing/studyflow.p12'
$pass = '.signing/password'
if (!(Test-Path $key)) {
    [Guid]::NewGuid().ToString('N') | Set-Content -Encoding ascii $pass
    Invoke-BuildTool "$java/keytool.exe" @('-genkeypair','-alias','studyflow','-keystore',$key,'-storepass:file',$pass,'-keyalg','RSA','-keysize','3072','-validity','10000','-dname','CN=StudyFlow')
}
Invoke-BuildTool "$java/java.exe" @('-jar',"$tools/lib/apksigner.jar",'sign','--ks',$key,'--ks-pass',"file:$pass",'--out',$apk,"$out/aligned.apk")
Invoke-BuildTool "$java/java.exe" @('-jar',"$tools/lib/apksigner.jar",'verify','--verbose',$apk)
$hash = (Get-FileHash -Algorithm SHA256 -Path $apk).Hash.ToLower()
"$hash  $name.apk" | Set-Content -Encoding ascii "$apk.sha256"
Write-Host "SHA-256: $hash"
