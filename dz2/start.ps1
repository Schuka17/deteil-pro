$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Ensure-Program($name, $package) {
    if (Get-Command $name -ErrorAction SilentlyContinue) { return }
    Write-Host "Требуется установка $package. Первая установка может занять несколько минут."
    & winget install --id $package --exact --accept-package-agreements --accept-source-agreements | Out-Host
    $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') + ';' + $env:Path
    if (!(Get-Command $name -ErrorAction SilentlyContinue)) { throw "Установи $package и снова открой START.cmd." }
}
try {
    if (!(Test-Path '.venv\Scripts\python.exe')) {
        if (Get-Command py -ErrorAction SilentlyContinue) { & py -3 -m venv .venv }
        else {
            Ensure-Program py.exe Python.Python.3.12
            & py -3 -m venv .venv
        }
        if ($LASTEXITCODE -ne 0) { throw 'Не удалось создать окружение Python.' }
    }
    & .\.venv\Scripts\python.exe -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) { throw 'Не удалось установить библиотеки Python.' }
    Ensure-Program ollama.exe Ollama.Ollama
    try { $null = Invoke-RestMethod 'http://127.0.0.1:11434/api/tags' -TimeoutSec 3 }
    catch {
        Start-Process ollama -ArgumentList 'serve' -WindowStyle Minimized
        Start-Sleep 4
    }
    & ollama pull qwen2.5:1.5b
    if ($LASTEXITCODE -ne 0) { throw 'Не удалось загрузить модель Ollama.' }
    Write-Host 'Прогреваю модель перед первой заявкой...'
    $null = Invoke-RestMethod 'http://127.0.0.1:11434/api/generate' -Method Post -ContentType application/json -Body '{"model":"qwen2.5:1.5b","prompt":"OK","stream":false,"keep_alive":"30m","options":{"num_predict":2}}' -TimeoutSec 180
    $choice = Read-Host 'Открыть публичную ссылку для сдачи? (Y/N)'
    if ($choice -eq 'Y') { Ensure-Program cloudflared.exe Cloudflare.cloudflared }
    $secret = Read-Host 'Вставь токен BotFather и нажми Enter (ввод скрыт)' -AsSecureString
    $env:BOT_TOKEN = [Net.NetworkCredential]::new('', $secret).Password
    $base = 'https://api.telegram.org/bot' + $env:BOT_TOKEN
    try { $bot = (Invoke-RestMethod ($base + '/getMe')).result }
    catch { throw 'Telegram не подтвердил токен. Проверь токен и доступ к Telegram.' }
    $code = 'DETAIL-' + [Guid]::NewGuid().ToString('N').Substring(0,8)
    Write-Host "Отправь боту @$($bot.username) с телефона сообщение: $code"
    $null = Read-Host 'После отправки нажми Enter'
    try {
        $offset = 0
        do {
            $batch = @((Invoke-RestMethod ($base + "/getUpdates?limit=100&offset=$offset")).result)
            $hit = $batch | Where-Object { $_.message.chat.type -eq 'private' -and $_.message.text -ceq $code } | Select-Object -First 1
            if ($batch.Count) { $offset = $batch[-1].update_id + 1 }
        } while (!$hit -and $batch.Count -eq 100)
    } catch { throw 'Не удалось прочитать сообщения нового бота в Telegram.' }
    if (!$hit) { throw 'Код не найден. Запусти START.cmd ещё раз и отправь новый код именно этому боту.' }
    $env:CHAT_ID = [string]$hit.message.chat.id
    if ($choice -eq 'Y') {
        $token = $env:BOT_TOKEN
        Remove-Item Env:BOT_TOKEN
        try { Start-Process cloudflared -ArgumentList 'tunnel','--url','http://127.0.0.1:8080' }
        finally { $env:BOT_TOKEN = $token }
        Write-Host 'В окне cloudflared появится публичный адрес https://...trycloudflare.com'
    }
    Write-Host 'Форма на ПК: http://127.0.0.1:8080 . Оставь это окно открытым.'
    & .\.venv\Scripts\python.exe app.py
} catch { Write-Host $_.Exception.Message -ForegroundColor Red }
finally { Remove-Item Env:BOT_TOKEN,Env:CHAT_ID -ErrorAction SilentlyContinue }
