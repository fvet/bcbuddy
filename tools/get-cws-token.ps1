<#
  Fetches the refresh token the release workflow needs for the Chrome Web Store.

  You run this once, by hand, after creating an OAuth client in Google Cloud.
  It opens your browser, catches the redirect on localhost, and swaps the code
  for a refresh token — the value that goes into the CWS_REFRESH_TOKEN secret.

  The token is printed and nothing is written to disk: it is a credential, and
  a file is easy to commit by accident.

  Usage:
    pwsh -File tools/get-cws-token.ps1 -ClientId <id> -ClientSecret <secret>

  See the "Releasing" section of DEVELOPMENT.md for the surrounding setup.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string]$ClientId,
  [Parameter(Mandatory)] [string]$ClientSecret,
  # Any free port; it only has to match what the OAuth client allows, and a
  # Desktop-app client allows every loopback port.
  [int]$Port = 8818
)

$ErrorActionPreference = 'Stop'

$redirect = "http://localhost:$Port/"
$scope = 'https://www.googleapis.com/auth/chromewebstore'

# Random bytes as base64url without padding: safe in a URL as it stands.
function ConvertTo-Base64Url([byte[]]$Bytes) {
  [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}
function New-RandomBase64Url {
  $bytes = New-Object byte[] 32
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  ConvertTo-Base64Url $bytes
}

# state: only a redirect that carries this value back was started by this run,
# so another page or process cannot slip its own code onto the loopback port.
$state = New-RandomBase64Url

# PKCE (S256): the code is worth nothing without the verifier, which never
# leaves this script until the token exchange.
$codeVerifier = New-RandomBase64Url
$sha256 = [System.Security.Cryptography.SHA256]::Create()
try {
  $codeChallenge = ConvertTo-Base64Url ($sha256.ComputeHash([System.Text.Encoding]::ASCII.GetBytes($codeVerifier)))
} finally {
  $sha256.Dispose()
}

# access_type=offline asks for a refresh token at all; prompt=consent asks for
# one again on a repeat run. Without both you get an access token that is dead
# in an hour and no way to renew it.
$authUrl = 'https://accounts.google.com/o/oauth2/v2/auth' +
  '?client_id=' + [uri]::EscapeDataString($ClientId) +
  '&redirect_uri=' + [uri]::EscapeDataString($redirect) +
  '&response_type=code' +
  '&access_type=offline' +
  '&prompt=consent' +
  '&scope=' + [uri]::EscapeDataString($scope) +
  '&state=' + $state +
  '&code_challenge=' + $codeChallenge +
  '&code_challenge_method=S256'

$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add($redirect)
try {
  $listener.Start()
} catch {
  throw "Could not listen on $redirect - is the port in use? Try -Port with another number. ($($_.Exception.Message))"
}

Write-Host ''
Write-Host 'A browser window is opening. Sign in with the account that owns the'
Write-Host 'Chrome Web Store item and approve the request.'
Write-Host ''
Write-Host 'Google will warn that the app is unverified: that is expected for an'
Write-Host 'app only you use. Choose "Advanced" and then "Go to ... (unsafe)".'
Write-Host ''
Write-Host "Waiting on $redirect ..."

try {
  Start-Process $authUrl | Out-Null
} catch {
  Write-Host ''
  Write-Host 'Could not open a browser. Paste this into one yourself:'
  Write-Host $authUrl
}

$stateOk = $false
try {
  $context = $listener.GetContext()   # blocks until Google redirects back
  $code = $context.Request.QueryString['code']
  $failure = $context.Request.QueryString['error']
  # Ordinal: base64url is case-sensitive, and PowerShell's -eq is not.
  $stateOk = [string]::Equals([string]$context.Request.QueryString['state'], $state,
    [System.StringComparison]::Ordinal)

  # Everything taken from the request is HTML-encoded before it goes into the page.
  $message = if (-not $stateOk) { 'Authorisation failed: this response was not started by the script (state mismatch). Run it again.' }
             elseif ($code) { 'Done. You can close this tab and go back to the terminal.' }
             else { 'Authorisation failed: ' + [System.Net.WebUtility]::HtmlEncode($failure) }
  $body = [System.Text.Encoding]::UTF8.GetBytes(
    "<!doctype html><meta charset=utf-8><title>BC Buddy</title>" +
    "<body style='font:15px system-ui;padding:2rem'>$message</body>")
  $context.Response.ContentType = 'text/html; charset=utf-8'
  $context.Response.OutputStream.Write($body, 0, $body.Length)
  $context.Response.Close()
} finally {
  $listener.Stop()
  $listener.Close()
}

if (-not $stateOk) { throw 'The redirect did not carry the state this script sent, so its code was not used. Run the script again.' }
if (-not $code) { throw "No authorisation code came back: $failure" }

$response = Invoke-RestMethod -Method Post -Uri 'https://oauth2.googleapis.com/token' -Body @{
  client_id     = $ClientId
  client_secret = $ClientSecret
  code          = $code
  code_verifier = $codeVerifier
  grant_type    = 'authorization_code'
  redirect_uri  = $redirect
}

if (-not $response.refresh_token) {
  throw 'Google returned no refresh token. Revoke the app at ' +
    'https://myaccount.google.com/permissions and run this again, so the ' +
    'consent screen appears afresh.'
}

Write-Host ''
Write-Host 'CWS_REFRESH_TOKEN:' -ForegroundColor Green
Write-Host $response.refresh_token
Write-Host ''
Write-Host 'The token stays in this terminal''s scrollback: clear it (Clear-Host, or close the window) once you have copied it.' -ForegroundColor Yellow
Write-Host 'Store it as a repository secret. It does not expire on its own, but'
Write-Host 'it dies after seven days if the OAuth consent screen is still in'
Write-Host '"Testing" — set it to "In production" first.'
