#!/usr/bin/env bash
# Makes an SSH key pair or a password on this computer, without showing the secret part.
#
#   bash scripts/cloudforge-secrets.sh key web_vm [--rsa] [--passphrase]
#   bash scripts/cloudforge-secrets.sh password [length]
#
# An AI assistant may run this script for you. It prints the public key and file names only:
# - A private key goes to ~/.ssh, outside this project.
# - Its public half goes to the ssh-public-keys folder of this project. It is not a secret.
# - A password goes to the clipboard. Paste it where it is asked for, then copy something else.
#
# An assistant that may open any file on this computer could still open the private key.
# Use --passphrase for a key that has to stay safe from that as well.
set -euo pipefail
umask 077

stop() { printf '%s\n' "$1" >&2; exit 1; }

# Fails when there is no clipboard, so a password is never printed instead.
to_clipboard() {
	if command -v clip.exe >/dev/null; then clip.exe
	elif command -v pbcopy >/dev/null; then pbcopy
	elif [ -n "${WAYLAND_DISPLAY:-}" ] && command -v wl-copy >/dev/null; then wl-copy
	elif [ -n "${DISPLAY:-}" ] && command -v xclip >/dev/null; then xclip -selection clipboard >/dev/null 2>&1
	else cat >/dev/null; return 1; fi
}

what=${1:-}
value=${2:-}
[ $# -gt 0 ] && shift
[ $# -gt 0 ] && shift

if [ "$what" = password ]; then
	value=${value:-24}
	[[ $value =~ ^[0-9]{2}$ ]] && [ "$value" -ge 16 ] && [ "$value" -le 64 ] || stop 'Give a length from 16 to 64.'
	# Letters and digits that are not mistaken for each other, and a hyphen, which every database takes.
	while :; do
		text=$(LC_ALL=C tr -dc 'a-km-np-zA-HJ-NP-Z2-9-' < <(head -c 4096 /dev/urandom))
		text=${text:0:value}
		[[ ${#text} -eq $value && $text =~ ^[a-zA-Z] && $text =~ [a-z] && $text =~ [A-Z] && $text =~ [0-9] ]] && break
	done
	printf %s "$text" | to_clipboard || stop 'The clipboard is not available, so no password was made.'
	echo "A password of $value characters is on the clipboard. It is not shown or saved."
	exit 0
fi

[ "$what" = key ] || stop 'Say what to make: key NAME, or password [LENGTH].'
LC_ALL=C
[[ $value =~ ^[A-Za-z_][A-Za-z0-9_-]{0,63}$ ]] || stop 'Give the key a name of letters, digits, _ and -, such as web_vm.'
command -v ssh-keygen >/dev/null || stop 'ssh-keygen was not found. Install OpenSSH, or make the key in CloudForge.'
kind=(-t ed25519)
secret=(-N '')
for option in "$@"; do
	case $option in
		# For what does not take Ed25519, such as azurerm_ssh_public_key and Windows on EC2.
		--rsa) kind=(-t rsa -b 4096) ;;
		# ssh-keygen asks you for the passphrase itself.
		--passphrase) secret=() ;;
		*) stop "Unknown option: $option" ;;
	esac
done

private=$HOME/.ssh/cloudforge_$value
if [ -e "$private" ]; then
	echo "The key $value was there already and has not changed."
else
	[ ! -e "$private.pub" ] || stop "$private.pub is there without its private key. Use another name."
	mkdir -p "$HOME/.ssh"
	ssh-keygen -q "${kind[@]}" ${secret[@]+"${secret[@]}"} -C "$value" -f "$private" || stop 'ssh-keygen could not make the key.'
fi
[ -f "$private.pub" ] || stop "$private.pub is missing. Make it again with: ssh-keygen -y -f \"$private\""

shared=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/ssh-public-keys
mkdir -p "$shared"
cp "$private.pub" "$shared/$value.pub"
echo "Private key: $private (stays on this computer)"
echo "Public key:  ssh-public-keys/$value.pub"
cat "$private.pub"
