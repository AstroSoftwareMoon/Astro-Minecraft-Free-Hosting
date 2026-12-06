# ─────────────────────────────────────────────────────────────────────────────
#  Astro Hosting — instalador para Windows 10/11
#
#  PowerShell (no hace falta administrador):
#    irm https://raw.githubusercontent.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/HEAD/scripts/install.ps1 | iex
#
#  Opciones (descargando el script):  .\install.ps1 -Port 8080 -NoStartup -Branch main
# ─────────────────────────────────────────────────────────────────────────────
param(
  [int]$Port = 8080,
  [string]$Branch = "HEAD",
  [string]$Dir = "$env:LOCALAPPDATA\Astro\app",
  [switch]$NoStartup,
  [switch]$NoJava,
  [switch]$Uninstall
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$Repo = "AstroSoftwareMoon/Astro-Minecraft-Free-Hosting"
$Data = "$env:USERPROFILE\.astro-hosting"
$Bin = "$env:LOCALAPPDATA\Astro\bin"

function Step($m) { Write-Host "`n> $m" -ForegroundColor Magenta }
function Ok($m)   { Write-Host "  + $m" -ForegroundColor Green }
function Warn($m) { Write-Host "  ! $m" -ForegroundColor Yellow }

Write-Host @"

      *    _        _
     / \  ___| |_ _ __ ___
    / _ \/ __| __| '__/ _ \    Astro Hosting
   / ___ \__ \ |_| | | (_) |   Minecraft hosting gratis y autoalojado
  /_/   \_\___/\__|_|  \___/

"@ -ForegroundColor Magenta

if ($Uninstall) {
  Step "Desinstalando"
  Unregister-ScheduledTask -TaskName "AstroHosting" -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item -Recurse -Force "$env:LOCALAPPDATA\Astro" -ErrorAction SilentlyContinue
  Ok "Programa eliminado. Tus servidores siguen en $Data"
  exit 0
}

function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}
function Has($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
$HasWinget = Has winget

# ── Node.js ─────────────────────────────────────────────────────────────────
Step "Node.js"
$nodeOk = $false
if (Has node) { $nodeOk = ([int]((node -p "process.versions.node.split('.')[0]") 2>$null)) -ge 18 }
if (-not $nodeOk) {
  if (-not $HasWinget) { throw "Instala Node.js LTS desde https://nodejs.org y vuelve a ejecutar el instalador." }
  winget install -e --id OpenJS.NodeJS.LTS --silent --accept-package-agreements --accept-source-agreements | Out-Null
  Refresh-Path
}
if (-not (Has node)) { throw "No se encontró Node.js tras instalarlo. Cierra y abre PowerShell y repite." }
Ok "Node.js $(node -v)"

# ── Java ────────────────────────────────────────────────────────────────────
if (-not $NoJava) {
  Step "Java (Eclipse Temurin 21 y 17)"
  if ($HasWinget) {
    foreach ($v in 21, 17) {
      $installed = Test-Path "C:\Program Files\Eclipse Adoptium\jre-$v*"
      if ($installed) { Ok "Java $v ya instalado"; continue }
      winget install -e --id "EclipseAdoptium.Temurin.$v.JRE" --silent --accept-package-agreements --accept-source-agreements | Out-Null
      Ok "Java $v"
    }
  } else { Warn "Sin winget: instala Java 21 desde https://adoptium.net" }
}

# ── Astro ───────────────────────────────────────────────────────────────────
Step "Descargando Astro Hosting"
$tmp = Join-Path $env:TEMP "astro-$(Get-Random)"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
Invoke-WebRequest "https://github.com/$Repo/archive/$Branch.zip" -OutFile "$tmp\astro.zip" -UseBasicParsing
Expand-Archive "$tmp\astro.zip" -DestinationPath $tmp -Force
$src = Get-ChildItem $tmp -Directory | Select-Object -First 1
if (Test-Path $Dir) { Remove-Item -Recurse -Force $Dir }
New-Item -ItemType Directory -Force -Path (Split-Path $Dir) | Out-Null
Move-Item $src.FullName $Dir
Remove-Item -Recurse -Force $tmp
Push-Location $Dir
npm install --omit=dev --no-audit --no-fund --loglevel=error | Out-Null
Pop-Location
Ok "Instalado en $Dir"

# ── `astro` command ─────────────────────────────────────────────────────────
New-Item -ItemType Directory -Force -Path $Bin | Out-Null
Set-Content -Path "$Bin\astro.cmd" -Encoding ASCII -Value "@echo off`r`nnode `"$Dir\bin\astro.js`" %*"
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath -notlike "*$Bin*") {
  [Environment]::SetEnvironmentVariable("Path", "$userPath;$Bin", "User")
  Refresh-Path
}
Ok "Comando 'astro' disponible (abre una terminal nueva si no lo encuentra)"

# ── config ──────────────────────────────────────────────────────────────────
$cfgDir = $Dir -replace '\\', '/'
node --input-type=module -e "const c = await import('file:///$cfgDir/src/config.js'); c.loadConfig(); c.updateConfig({ panel: { port: $Port } });"

# ── firewall: allow the panel on the local network only ────────────────────
try {
  New-NetFirewallRule -DisplayName "Astro Hosting panel" -Direction Inbound -Protocol TCP -LocalPort $Port -Profile Private -Action Allow -ErrorAction Stop | Out-Null
  Ok "Firewall: panel accesible en tu red privada"
} catch { Warn "No se pudo añadir la regla de firewall (requiere administrador). No es obligatorio." }

# ── start with Windows ──────────────────────────────────────────────────────
$node = (Get-Command node).Source
if (-not $NoStartup) {
  $action = New-ScheduledTaskAction -Execute $node -Argument "`"$Dir\bin\astro.js`" start" -WorkingDirectory $Dir
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName "AstroHosting" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  Start-ScheduledTask -TaskName "AstroHosting"
  Ok "Astro arranca al iniciar sesión (tarea 'AstroHosting')"
} else {
  Start-Process -FilePath $node -ArgumentList "`"$Dir\bin\astro.js`" start" -WindowStyle Hidden
}

$code = $null
for ($i = 0; $i -lt 30 -and -not $code; $i++) {
  Start-Sleep -Milliseconds 500
  if (Test-Path "$Data\setup.token") { $code = (Get-Content "$Data\setup.token" -Raw).Trim() }
}

Write-Host "`n+ Astro Hosting instalado." -ForegroundColor Green
Write-Host "`n  Panel:           http://localhost:$Port" -ForegroundColor Cyan
if ($code) { Write-Host "  Codigo de setup: $code   (crea tu cuenta de administrador)" }
Write-Host @"

  Terminal:
    astro create Survival --software paper --accept-eula
    astro start Survival
    astro console Survival

  Protege tu IP: no abras puertos en tu router. Usa Red > Tunel en el panel
  con un relay en un VPS barato (ver docs/TUNNEL.md).

  Te gusta? Dale una estrella: https://github.com/$Repo
"@
Start-Process "http://localhost:$Port"
