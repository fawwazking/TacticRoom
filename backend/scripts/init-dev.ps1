$ErrorActionPreference = 'Stop'
$backendRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$envPath = Join-Path $backendRoot '.env'
if (Test-Path -LiteralPath $envPath) { throw '.env already exists; refusing to overwrite local settings.' }
function New-LocalSecret {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
}
$dbPassword = New-LocalSecret
$template = [System.IO.File]::ReadAllText((Join-Path $backendRoot '.env.example'))
$template = $template.Replace('REPLACE_WITH_LOCAL_DB_PASSWORD', $dbPassword)
$template = $template.Replace('REPLACE_WITH_AT_LEAST_32_RANDOM_BYTES', (New-LocalSecret))
$template = $template.Replace('REPLACE_WITH_DEMO_PASSWORD', (New-LocalSecret))
$template = $template.Replace('REPLACE_WITH_ANOTHER_DEMO_PASSWORD', (New-LocalSecret))
[System.IO.File]::WriteAllText($envPath, $template, (New-Object System.Text.UTF8Encoding($false)))
Write-Output 'Created backend/.env with random development credentials. No secrets printed.'
Write-Output 'Keep .env private; demo passwords are DEMO_OWNER_PASSWORD and DEMO_PLAYER_PASSWORD in that file.'
