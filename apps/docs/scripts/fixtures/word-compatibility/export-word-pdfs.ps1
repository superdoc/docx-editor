# Exports every .docx in the current directory to <name>.pdf with Microsoft Word
# for Windows, and writes word-export.json: Word's version and build and, per
# document, its SHA-256, the page count Word reports and the outcome.
#
# Run it in a folder that holds the built test documents, on a Windows machine
# with Word installed. Then pass that folder to
# render-word-compatibility-screenshots.mts, which turns the PDFs into the page
# images the Word comparison shows.
#
# It opens each document read-only, saves no document and changes no Word
# option. A document Word does not finish within $DocumentTimeoutSeconds is
# recorded as failed: the Word this script started is ended and the next
# document gets a new one.
$ErrorActionPreference = 'Stop'
$DocumentTimeoutSeconds = 120
$work = (Get-Location).Path
$heartbeat = Join-Path $env:TEMP ("word-export-heartbeat-{0}.txt" -f $PID)
$watchdogFile = Join-Path $env:TEMP ("word-export-watchdog-{0}.ps1" -f $PID)
$report = [ordered]@{
    schema    = 'superdoc.docs.word-compatibility-export.v1'
    startedAt = [DateTime]::UtcNow.ToString('o')
    word      = $null
    documents = @()
}

# The watchdog ends only the Word process named in the heartbeat file, and only
# when that file has not changed for longer than the limit.
@'
param([string]$Heartbeat, [int]$ParentId, [int]$LimitSeconds)
while (Get-Process -Id $ParentId -ErrorAction SilentlyContinue) {
    Start-Sleep -Seconds 5
    $file = Get-Item -LiteralPath $Heartbeat -ErrorAction SilentlyContinue
    if (-not $file) { continue }
    if (((Get-Date) - $file.LastWriteTime).TotalSeconds -le $LimitSeconds) { continue }
    $wordId = 0
    if ([int]::TryParse((Get-Content -LiteralPath $Heartbeat -TotalCount 1), [ref]$wordId) -and $wordId -gt 0) {
        Stop-Process -Id $wordId -Force -ErrorAction SilentlyContinue
    }
    Remove-Item -LiteralPath $Heartbeat -Force -ErrorAction SilentlyContinue
}
'@ | Set-Content -LiteralPath $watchdogFile -Encoding UTF8

$watchdog = Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -WindowStyle Hidden -PassThru -ArgumentList @(
    '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $watchdogFile + '"'),
    '-Heartbeat', ('"' + $heartbeat + '"'), '-ParentId', $PID, '-LimitSeconds', $DocumentTimeoutSeconds
)

$word = $null
$wordId = 0
$exitCode = 0

function Start-Word {
    $before = @(Get-Process -Name WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
    $application = New-Object -ComObject Word.Application
    $application.Visible = $false
    $application.DisplayAlerts = 0        # wdAlertsNone
    $application.AutomationSecurity = 3   # msoAutomationSecurityForceDisable: never run macros
    $started = @(Get-Process -Name WINWORD -ErrorAction SilentlyContinue | Where-Object { $before -notcontains $_.Id })
    $script:wordId = if ($started.Count -eq 1) { $started[0].Id } else { 0 }
    return $application
}

try {
    $files = @(Get-ChildItem -LiteralPath $work -Filter '*.docx' | Sort-Object Name)
    foreach ($file in $files) {
        $entry = [ordered]@{
            name   = $file.Name
            sha256 = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        }
        $timer = [Diagnostics.Stopwatch]::StartNew()
        $doc = $null
        try {
            if (-not $word) {
                $word = Start-Word
                if (-not $report.word) {
                    $os = Get-CimInstance Win32_OperatingSystem
                    $report.word = [ordered]@{
                        application = 'Microsoft Word for Windows'
                        version     = [string]$word.Version
                        build       = [string]$word.Build
                        windows     = ('{0} {1}' -f $os.Caption, $os.Version)
                    }
                }
            }
            Set-Content -LiteralPath $heartbeat -Value @($wordId, $file.Name) -Encoding ASCII
            # Word's COM methods need plain strings: a wrapped PowerShell object makes them hang.
            $source = [string]$file.FullName
            $pdf = [string][IO.Path]::ChangeExtension($file.FullName, '.pdf')
            # Open(FileName, ConfirmConversions, ReadOnly, AddToRecentFiles)
            $doc = $word.Documents.Open($source, $false, $true, $false)
            # ExportAsFixedFormat(OutputFileName, ExportFormat 17 = PDF, OpenAfterExport, OptimizeFor 0 = print,
            #   Range 0 = whole document, From, To, Item 0 = content without markup, IncludeDocProps, KeepIRM,
            #   CreateBookmarks 0 = none, DocStructureTags, BitmapMissingFonts, UseISO19005_1)
            $doc.ExportAsFixedFormat($pdf, 17, $false, 0, 0, 1, 1, 0, $false, $true, 0, $false, $true, $false)
            $entry.pages = [int]$doc.ComputeStatistics(2)   # wdStatisticPages
            $entry.pdf = [IO.Path]::GetFileName($pdf)
            $entry.status = 'exported'
        } catch {
            $entry.status = 'failed'
            $entry.error = [string]$_.Exception.Message
            $exitCode = 1
        } finally {
            $entry.elapsedMs = [int]$timer.ElapsedMilliseconds
            # When Word's process could not be identified, assume it is still running.
            $alive = if ($wordId -gt 0) { [bool](Get-Process -Id $wordId -ErrorAction SilentlyContinue) } else { $true }
            if ($alive -and $entry.status -eq 'exported') {
                try { $doc.Close(0) } catch { }   # wdDoNotSaveChanges
            } else {
                # A failed or timed-out document leaves Word in an unknown state: start a new one.
                if ($entry.status -eq 'failed' -and -not $alive) {
                    $entry.error = "Word did not finish within $DocumentTimeoutSeconds seconds. " + $entry.error
                }
                if ($alive) { try { $doc.Close(0) } catch { }; try { $word.Quit(0) } catch { } }
                $word = $null
            }
            Remove-Item -LiteralPath $heartbeat -Force -ErrorAction SilentlyContinue
        }
        $report.documents += $entry
    }
} catch {
    $report.error = [string]$_.Exception.Message
    $exitCode = 1
} finally {
    if ($word) { try { $word.Quit(0) } catch { } }
    if ($watchdog) { Stop-Process -Id $watchdog.Id -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $heartbeat, $watchdogFile -Force -ErrorAction SilentlyContinue
    $report.finishedAt = [DateTime]::UtcNow.ToString('o')
    $json = $report | ConvertTo-Json -Depth 6
    [IO.File]::WriteAllText((Join-Path $work 'word-export.json'), $json, [Text.UTF8Encoding]::new($false))
}

$exported = @($report.documents | Where-Object { $_.status -eq 'exported' }).Count
Write-Output ("exported {0} of {1} document(s)" -f $exported, @($report.documents).Count)
exit $exitCode
