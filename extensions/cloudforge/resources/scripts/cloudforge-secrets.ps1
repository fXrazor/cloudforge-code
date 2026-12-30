<#
.SYNOPSIS
Makes an SSH key pair or a password on this computer, without showing the secret part.

.DESCRIPTION
An AI assistant may run this script for you. It prints the public key and file names only:
- A private key goes to the .ssh folder in your user profile, outside this project.
- Its public half goes to the ssh-public-keys folder of this project. It is not a secret.
- A password goes to the clipboard. Paste it where it is asked for, then copy something else.

An assistant that may open any file on this computer could still open the private key.
Use -Passphrase for a key that has to stay safe from that as well.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File scripts\cloudforge-secrets.ps1 key web_vm
.EXAMPLE
powershell -ExecutionPolicy Bypass -File scripts\cloudforge-secrets.ps1 key web_vm -Rsa -Passphrase
.EXAMPLE
powershell -ExecutionPolicy Bypass -File scripts\cloudforge-secrets.ps1 password 32
#>
param(
	[Parameter(Position = 0)][string]$What = '',
	# The name of the key, or the length of the password.
	[Parameter(Position = 1)][string]$Value = '',
	# RSA 4096 for what does not take Ed25519, such as azurerm_ssh_public_key and Windows on EC2.
	[switch]$Rsa,
	# Asks you for a passphrase that protects the private key file.
	[switch]$Passphrase
)
$ErrorActionPreference = 'Stop'

function Stop-With([string]$Message) {
	[Console]::Error.WriteLine($Message)
	exit 1
}

if ($What -ne 'key' -and $What -ne 'password') { Stop-With 'Say what to make: key NAME, or password [LENGTH].' }

if ($What -eq 'password') {
	if (-not $Value) { $Value = '24' }
	if ($Value -cnotmatch '^[0-9]{2}$' -or [int]$Value -lt 16 -or [int]$Value -gt 64) { Stop-With 'Give a length from 16 to 64.' }
	# Letters and digits that are not mistaken for each other, and a hyphen, which every database takes.
	$letters = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789-'
	$limit = 256 - (256 % $letters.Length)
	$random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
	$byte = New-Object byte[] 1
	do {
		$made = New-Object System.Text.StringBuilder
		while ($made.Length -lt [int]$Value) {
			$random.GetBytes($byte)
			# Bytes past the last whole round would make some letters more likely.
			if ($byte[0] -lt $limit) { [void]$made.Append($letters[$byte[0] % $letters.Length]) }
		}
		$text = $made.ToString()
	} until ($text -cmatch '^[a-zA-Z]' -and $text -cmatch '[a-z]' -and $text -cmatch '[A-Z]' -and $text -cmatch '[0-9]')
	$copied = $false
	try { Set-Clipboard -Value $text; $copied = (Get-Clipboard -Raw) -ceq $text } catch { }
	if (-not $copied) { Stop-With 'The clipboard is not available, so no password was made.' }
	Write-Output "A password of $Value characters is on the clipboard. It is not shown or saved."
	exit 0
}

if ($Value -cnotmatch '^[A-Za-z_][A-Za-z0-9_-]{0,63}$') { Stop-With 'Give the key a name of letters, digits, _ and -, such as web_vm.' }
$keygen = Get-Command ssh-keygen -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $keygen) { Stop-With 'ssh-keygen was not found. Add the Windows feature "OpenSSH Client", or make the key in CloudForge.' }

$folder = Join-Path $HOME '.ssh'
$private = Join-Path $folder "cloudforge_$Value"
$public = "$private.pub"
$found = Test-Path -LiteralPath $private
if (-not $found) {
	if (Test-Path -LiteralPath $public) { Stop-With "$public is there without its private key. Use another name." }
	[void](New-Item -ItemType Directory -Force -Path $folder)
	$kind = if ($Rsa) { @('-t', 'rsa', '-b', '4096') } else { @('-t', 'ed25519') }
	if ($Passphrase) {
		& $keygen.Source -q @kind -C $Value -f $private
		$code = $LASTEXITCODE
	} else {
		# Started this way because Windows PowerShell leaves an empty argument out.
		$start = New-Object System.Diagnostics.ProcessStartInfo
		$start.FileName = $keygen.Source
		$start.Arguments = ($kind -join ' ') + " -q -N `"`" -C $Value -f `"$private`""
		$start.UseShellExecute = $false
		$process = [System.Diagnostics.Process]::Start($start)
		$process.WaitForExit()
		$code = $process.ExitCode
	}
	if ($code -ne 0) { Stop-With 'ssh-keygen could not make the key.' }
}
if (-not (Test-Path -LiteralPath $public)) { Stop-With "$public is missing. Make it again with: ssh-keygen -y -f `"$private`"" }

$shared = Join-Path (Split-Path -Parent $PSScriptRoot) 'ssh-public-keys'
[void](New-Item -ItemType Directory -Force -Path $shared)
Copy-Item -LiteralPath $public -Destination (Join-Path $shared "$Value.pub") -Force
if ($found) { Write-Output "The key $Value was there already and has not changed." }
Write-Output "Private key: $private (stays on this computer)"
Write-Output "Public key:  ssh-public-keys/$Value.pub"
Write-Output (Get-Content -LiteralPath $public -Raw).Trim()
