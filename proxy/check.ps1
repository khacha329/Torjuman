<#
.SYNOPSIS
  Checks a deployed Ḥāshiya proxy end to end, before wiring PROXY_URL into the build.

.DESCRIPTION
  worker.js is verified locally against a stubbed upstream by `npm run verify`.
  What that cannot tell you is whether the real services answer *Cloudflare*.
  shamela.ws and dorar.net both treat unfamiliar clients differently, and
  dorar 403s aggressively — so a Worker that is perfectly correct can still be
  refused by the upstream. This finds that out here rather than from a failed
  import on the tablet.

  Output is deliberately ASCII markers rather than Arabic, because Windows
  PowerShell 5.1 mangles UTF-8 response bodies on display and a mangled title
  tells you nothing.

  The requests go through curl.exe (in System32 since Windows 10 1803), not
  Invoke-WebRequest. dorar.net's Cloudflare protection judges the client that
  called the Worker, not only the Worker: through the same Worker, with the
  same headers reaching dorar, curl and Chromium (the app's own fetch) get
  200 while every .NET client (Invoke-WebRequest, WebClient, HttpClient) and
  Node's fetch get dorar's "You are unable to access dorar.net" 403, measured
  2026-12-02 (FOUND_ISSUES 153). So this script failed a working proxy. curl
  is refused only when the Worker is, as the tablet would be.

.EXAMPLE
  .\check.ps1 -WorkerUrl https://hashiya-proxy.khacha329.workers.dev

.EXAMPLE
  .\check.ps1 -WorkerUrl https://hashiya-proxy-staging.khacha329.workers.dev -Origin https://hashiya-staging.khacha329.workers.dev
  (staging allows the staging site's origin only)

.EXAMPLE
  .\check.ps1 -Shares
  (asks for the token without echoing it)
  The shared-chapters probe (docs/plans/share-updates.md, step 11; the
  owner's answer of 2026-12-14, question 2), against STAGING unless
  -WorkerUrl and -Origin say otherwise. It writes to the Worker's KV: a
  good PUT, GET and DELETE of a throwaway id, a wrong token, and a body
  longer than its Content-Length followed by GETs, now and after a minute
  (what the in-memory KV of verify:share cannot show, P3-D5). The token is
  asked for without echo: never an argument, never printed. Do not type it
  into the console as `$env:...= '...'`: PSReadLine saves every line typed
  in ConsoleHost_history.txt, and a transcript would keep it too. curl is
  given it in a header file that is deleted at the end, so it is not on any
  command line either.
#>
param(
  [string] $WorkerUrl = '',

  # Must match ALLOWED_ORIGINS in wrangler.toml. Scheme + host, no path.
  [string] $Origin = '',

  # The shared-chapters probe instead of the forwarding routes.
  [switch] $Shares
)

$StagingWorker = 'https://hashiya-proxy-staging.khacha329.workers.dev'
$StagingOrigin = 'https://hashiya-staging.khacha329.workers.dev'
if ($Shares) {
  if (-not $WorkerUrl) { $WorkerUrl = $StagingWorker }
  if (-not $Origin) { $Origin = $StagingOrigin }
} else {
  if (-not $WorkerUrl) {
    Write-Host "`n-WorkerUrl is required (or -Shares, which defaults to staging).`n" -ForegroundColor Red
    exit 2
  }
  if (-not $Origin) { $Origin = 'https://khacha329.github.io' }
}

$W = $WorkerUrl.TrimEnd('/')
$pass = 0
$fail = 0

function Report($label, $ok, $detail) {
  if ($ok) { $script:pass++; Write-Host "  ok    $label $detail" }
  else { $script:fail++; Write-Host "  FAIL  $label $detail" -ForegroundColor Red }
}

# curl.exe by its full name: in Windows PowerShell 5.1 a bare `curl` is an
# alias of Invoke-WebRequest, the client dorar refuses (see the description).
$Curl = Join-Path $env:SystemRoot 'System32\curl.exe'
if (-not (Test-Path $Curl)) {
  Write-Host "`nNo $Curl (Windows 10 1803 and later ship it). Without it this script cannot tell a working proxy from a refused one.`n" -ForegroundColor Red
  exit 2
}
$BodyFile = [IO.Path]::GetTempFileName()

# Returns a status/body pair; status 0 when there was no answer at all, with
# curl's own message as the body. The body is read as UTF-8 from a file, since
# piping curl's output through PowerShell 5.1 would decode it in the console's
# code page.
function Fetch($path, $withOrigin = $Origin) {
  $arguments = @('--silent', '--show-error', '--max-time', '30', '--output', $BodyFile, '--write-out', '%{http_code}')
  if ($withOrigin) { $arguments += @('--header', "Origin: $withOrigin") }
  $status = & $Curl @arguments "$W$path" 2>&1
  if ($LASTEXITCODE -ne 0) { return @{ status = 0; body = "$status" } }
  return @{ status = [int]"$status"; body = [IO.File]::ReadAllText($BodyFile, [Text.Encoding]::UTF8) }
}

Write-Host "`nChecking $W`n"

if ($Shares) {
  # ---- shared chapters (/shares/) -------------------------------------------
  # The prompt is the way to give the token. HASHIYA_PUBLISH_TOKEN is read
  # only for a value set by other means than typing it at a console (a
  # parent process or a secret manager), since a line typed into PowerShell
  # lands in PSReadLine's history file.
  $token = $env:HASHIYA_PUBLISH_TOKEN
  if (-not $token) {
    $secure = Read-Host 'Publishing token for this Worker (not shown)' -AsSecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
      $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    } finally {
      # The unmanaged copy is zeroed and freed at once.
      [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
  }
  if (-not $token) {
    Write-Host "`nNo token given.`n" -ForegroundColor Red
    exit 2
  }
  $random = [Security.Cryptography.RandomNumberGenerator]::Create()
  # The comma keeps PowerShell from unrolling the array into object[].
  function RandomBytes($count) { $b = New-Object byte[] $count; $random.GetBytes($b); return , $b }
  # A share id as the app makes one: 22 base64url characters.
  function NewId { return ([Convert]::ToBase64String((RandomBytes 16))).TrimEnd('=').Replace('+', '-').Replace('/', '_') }
  # A file the Worker accepts: HSH2, flags 0, the id's length, the id, a
  # 12-byte IV, then bytes the Worker cannot check without the key.
  function ShareFile($id, $bodyBytes) {
    $idBytes = [Text.Encoding]::ASCII.GetBytes($id)
    $out = New-Object Collections.Generic.List[byte]
    $out.AddRange([Text.Encoding]::ASCII.GetBytes('HSH2'))
    $out.Add(0); $out.Add([byte]$idBytes.Length)
    $out.AddRange([byte[]]$idBytes); $out.AddRange([byte[]](RandomBytes 12)); $out.AddRange([byte[]](RandomBytes $bodyBytes))
    return , $out.ToArray()
  }
  # The token reaches curl only in this file (curl -H @file), deleted at the end.
  $GoodHeader = [IO.Path]::GetTempFileName()
  $WrongHeader = [IO.Path]::GetTempFileName()
  $UploadFile = [IO.Path]::GetTempFileName()
  # curl writes its own errors here (--stderr), not to PowerShell's stderr:
  # under Windows PowerShell 5.1 with ErrorActionPreference 'Stop' (below), a
  # native command's stderr line redirected with 2>&1 becomes a terminating
  # NativeCommandError, so the over-length PUT, the call most likely to make
  # curl complain, would end the probe before its GETs and cleanup.
  $CurlErrors = [IO.Path]::GetTempFileName()
  [IO.File]::WriteAllText($GoodHeader, "X-Publish-Token: $token`r`n")
  [IO.File]::WriteAllText($WrongHeader, "X-Publish-Token: wrong-$(NewId)`r`n")
  $token = $null

  # Status and body length; the body itself is never printed (it is a share,
  # or the Worker's JSON, which holds no token either way).
  function Share($method, $id, $headerFile, $bytes, $forcedLength) {
    $arguments = @('--silent', '--show-error', '--stderr', $CurlErrors, '--max-time', '60', '--output', $BodyFile,
      '--write-out', '%{http_code}', '--request', $method, '--header', "Origin: $Origin")
    if ($headerFile) { $arguments += @('--header', "@$headerFile") }
    if ($bytes) {
      [IO.File]::WriteAllBytes($UploadFile, $bytes)
      $arguments += @('--header', 'Content-Type: application/octet-stream', '--data-binary', "@$UploadFile")
      if ($forcedLength) { $arguments += @('--header', "Content-Length: $forcedLength") }
    }
    if (Test-Path $BodyFile) { Clear-Content $BodyFile }
    $status = & $Curl @arguments "$W/shares/$id"
    $length = 0
    if (Test-Path $BodyFile) { $length = (Get-Item $BodyFile).Length }
    if ($LASTEXITCODE -ne 0) { return @{ status = 0; length = $length; note = ([IO.File]::ReadAllText($CurlErrors)).Trim() } }
    return @{ status = [int]"$status"; length = $length; bytes = [IO.File]::ReadAllBytes($BodyFile); note = '' }
  }

  # Any script error stops the probe and fails it, rather than letting a
  # half-run probe end in PASS.
  $ErrorActionPreference = 'Stop'
  try {
    Write-Host '=== shared chapters: the route ==='
    $r = Share 'GET' (NewId) $null $null $null
    Report 'GET of an unknown id is 404' ($r.status -eq 404) "(got $($r.status))"
    $optionsArgs = @('--silent', '--show-error', '--stderr', $CurlErrors, '--max-time', '30', '--request', 'OPTIONS', '--include', '--output', $BodyFile,
      '--header', "Origin: $Origin", '--header', 'Access-Control-Request-Method: PUT',
      '--header', 'Access-Control-Request-Headers: content-type,x-publish-token')
    & $Curl @optionsArgs "$W/shares/$(NewId)" | Out-Null
    $preflight = [IO.File]::ReadAllText($BodyFile)
    Report 'OPTIONS allows PUT, DELETE and X-Publish-Token' (($preflight -match '(?i)allow-methods:[^\r\n]*PUT') -and ($preflight -match '(?i)allow-methods:[^\r\n]*DELETE') -and ($preflight -match '(?i)allow-headers:[^\r\n]*x-publish-token')) ''

    Write-Host "`n=== shared chapters: the token ==="
    $id = NewId
    $r = Share 'PUT' $id $null (ShareFile $id 64) $null
    Report 'PUT with no token is 401' ($r.status -eq 401) "(got $($r.status))"
    $r = Share 'PUT' $id $WrongHeader (ShareFile $id 64) $null
    Report 'PUT with a wrong token is 401' ($r.status -eq 401) "(got $($r.status))"
    $r = Share 'GET' $id $null $null $null
    Report '  and nothing was stored' ($r.status -eq 404) "(got $($r.status))"

    Write-Host "`n=== shared chapters: a round trip ==="
    $id = NewId
    $file = ShareFile $id 2000
    $r = Share 'PUT' $id $GoodHeader $file $null
    Report 'PUT with the token is 204' ($r.status -eq 204) "(got $($r.status))"
    $r = Share 'GET' $id $null $null $null
    $same = ($r.status -eq 200) -and ($r.length -eq $file.Length) -and ([Convert]::ToBase64String($r.bytes) -eq [Convert]::ToBase64String($file))
    Report 'GET returns exactly the bytes put' $same "(got $($r.status), $($r.length) bytes of $($file.Length))"
    $r = Share 'DELETE' $id $GoodHeader $null $null
    Report 'DELETE with the token is 204' ($r.status -eq 204) "(got $($r.status))"
    $r = Share 'GET' $id $null $null $null
    Report '  and GET is 404 after it (here; elsewhere within about a minute)' ($r.status -eq 404) "(got $($r.status))"

    Write-Host "`n=== shared chapters: a body longer than its Content-Length (P3-D5) ==="
    # What the in-memory KV cannot show: whether Cloudflare refuses or cuts
    # the body, and whether an errored stream leaves KV untouched. Either
    # outcome passes if a GET then finds nothing, or no more than the stated
    # length; recorded either way.
    $id = NewId
    $stated = 1000
    $r = Share 'PUT' $id $GoodHeader (ShareFile $id 8000) $stated
    $putNote = $r.note
    Write-Host "  note  the PUT stating $stated bytes and sending 8,040 answered $($r.status) $putNote"
    $r = Share 'GET' $id $null $null $null
    Report 'GET after it: 404, or no more than the stated length' (($r.status -eq 404) -or (($r.status -eq 200) -and ($r.length -le $stated))) "(got $($r.status), $($r.length) bytes)"
    Write-Host '  waiting 65 s for KV to propagate...'
    Start-Sleep -Seconds 65
    $r = Share 'GET' $id $null $null $null
    Report 'GET a minute later: still 404, or no more than the stated length' (($r.status -eq 404) -or (($r.status -eq 200) -and ($r.length -le $stated))) "(got $($r.status), $($r.length) bytes)"
    $r = Share 'DELETE' $id $GoodHeader $null $null
    Report 'cleaned up (DELETE 204)' ($r.status -eq 204) "(got $($r.status))"
  } catch {
    Report 'the probe ran to the end' $false "($($_.Exception.Message))"
  } finally {
    Remove-Item $GoodHeader, $WrongHeader, $UploadFile, $CurlErrors, $BodyFile -ErrorAction SilentlyContinue
  }

  if ($fail -eq 0) {
    Write-Host "`nPASS - $pass/$pass share checks passed.`n" -ForegroundColor Green
    exit 0
  }
  Write-Host "`nFAIL - $fail of $($pass + $fail) share checks failed.`n" -ForegroundColor Red
  exit 1
}

Write-Host '=== shamela.ws ==='
# 9260 is a real book (Sharḥ Riyāḍ aṣ-Ṣāliḥīn) and is in the catalog. Note that
# a nonexistent id still returns 200 with a generic page, which is exactly why
# this looks for a book-page marker and not merely for HTML.
$r = Fetch '/shamela/book/9260'
Report 'answers 200' ($r.status -eq 200) "(got $($r.status))"
Report 'body is a real book page, not the generic shell' ($r.body -match 'betaka-index') '(betaka-index marker)'
Report 'carries an author link' ($r.body -match '/author/') ''
# The table of contents as the import reads it (shamela/parseBook.ts,
# parseToc): entries in div.betaka-index linking to the book's pages. Until
# 2026 this was a size check, more than 40,000 characters against the
# ~76,000 of fixtures/book-9260.html, whose contents list 357 entries inline.
# shamela.ws now sends only the top level (21 entries, 15 branches the import
# fetches from /ajax/titlechilds), ~28 KB whoever asks — a browser's
# User-Agent or curl's, directly or through the Worker (FOUND_ISSUES 153) —
# so the size no longer told a full page from a lighter one.
$tocEntries = 0
$toc = [regex]::Match($r.body, 'class="betaka-index"[\s\S]*?</div>')
if ($toc.Success) { $tocEntries = ([regex]::Matches($toc.Value, 'href="[^"]*/book/9260/\d+"')).Count }
Report 'lists the table of contents' ($tocEntries -gt 0) "($tocEntries entries linking to the book's pages)"

Write-Host "`n=== dorar.net (the one most likely to refuse a datacentre IP) ==="
# innamā al-aʿmāl bi-l-niyyāt — the most-cited hadith there is.
$q = '%D8%A5%D9%86%D9%85%D8%A7%20%D8%A7%D9%84%D8%A3%D8%B9%D9%85%D8%A7%D9%84%20%D8%A8%D8%A7%D9%84%D9%86%D9%8A%D8%A7%D8%AA'
$r = Fetch "/dorar/dorar_api.json?skey=$q"
Report 'answers 200' ($r.status -eq 200) "(got $($r.status))"
Report 'returned JSON, not an HTML block page' ($r.body.TrimStart().StartsWith('{')) ''
Report 'the payload has records' ($r.body -match 'ahadith') ''

Write-Host "`n=== api.quran.com ==="
$r = Fetch '/quran-api/api/v4/verses/by_key/2:255?fields=text_uthmani'
Report 'answers 200' ($r.status -eq 200) "(got $($r.status))"
Report 'returned a verse' ($r.body -match 'text_uthmani') ''

Write-Host "`n=== the guards ==="
$r = Fetch '/shamela/book/9260' 'https://evil.example'
Report 'an unlisted origin is refused' ($r.status -eq 403) "(got $($r.status))"
$r = Fetch '/sunnah/v1/collections'
Report 'sunnah is off, so no API key can transit' ($r.status -eq 404) "(got $($r.status))"
$r = Fetch '/nope/x'
Report 'an unlisted host is refused' ($r.status -eq 404) "(got $($r.status))"

Remove-Item $BodyFile -ErrorAction SilentlyContinue

if ($fail -eq 0) {
  Write-Host "`nPASS - $pass/$pass checks passed." -ForegroundColor Green
  Write-Host "Set the PROXY_URL repository variable to $W and re-run the deploy workflow.`n"
} else {
  Write-Host "`nFAIL - $fail of $($pass + $fail) checks failed.`n" -ForegroundColor Red
  exit 1
}
