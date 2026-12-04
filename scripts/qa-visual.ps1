$ErrorActionPreference = 'Stop'

Set-Location (Join-Path $PSScriptRoot '..')

$runId = 'visual-qa-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff')
$destination = Join-Path (Get-Location) "artifacts\$runId"

New-Item -ItemType Directory -Path $destination -ErrorAction Stop | Out-Null

$env:NANTI_CREATOR_THEME_SCREENSHOTS = $destination
$env:NANTI_QA_RUN_ID = $runId
$env:NANTI_CREATOR_THEME_BASELINE = '0'

try {
    node --import tsx tests/browser-creator-themes.mjs

    if ($LASTEXITCODE -ne 0) {
        throw 'Playwright testing failed. Partial artifacts retained.'
    }

    $manifestPath = Join-Path $destination 'bug-notes-manifest.json'
    $manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
    $images = @(Get-ChildItem $destination -Filter '*.png' -File)
    $entries = @($manifest.screenshots)

    $duplicates = @($entries | Group-Object file | Where-Object Count -gt 1)

    if ($duplicates.Count -gt 0) {
        throw 'Duplicate manifest entries.'
    }

    if ($entries.Count -ne $images.Count) {
        throw 'Screenshot and manifest count mismatch.'
    }

    foreach ($entry in $entries) {
        if (-not (Test-Path (Join-Path $destination $entry.file) -PathType Leaf)) {
            throw "Missing screenshot: $($entry.file)"
        }

        if (-not $entry.url -or -not $entry.viewport.width -or -not $entry.viewport.height) {
            throw "Incomplete metadata: $($entry.file)"
        }
    }

    if ($entries.Count -ne 32) {
        throw "Expected 32 screenshots, received $($entries.Count)."
    }

    Write-Host "`nQA COMPLETE" -ForegroundColor Green
    Write-Host "Screenshots : $($images.Count)"
    Write-Host "Manifest    : VALID"
    Write-Host "Output      : $destination"
}
finally {
    Remove-Item Env:NANTI_CREATOR_THEME_SCREENSHOTS -ErrorAction SilentlyContinue
    Remove-Item Env:NANTI_QA_RUN_ID -ErrorAction SilentlyContinue
    Remove-Item Env:NANTI_CREATOR_THEME_BASELINE -ErrorAction SilentlyContinue

    explorer.exe $destination
}
