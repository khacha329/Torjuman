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
  (staging allows the staging site's origin, and the dev server on port 5183)
#>
param(
  [Parameter(Mandatory = $true)]
  [string] $WorkerUrl,

  # Must match ALLOWED_ORIGINS in wrangler.toml. Scheme + host, no path.
  [string] $Origin = 'https://khacha329.github.io'
)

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
