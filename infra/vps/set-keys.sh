#!/usr/bin/env bash
# Switches on real e-mail and the AI assistant. Asks for the keys, tries them, and only then starts the site with them.
# Run it yourself, as root, in a terminal: ssh -t … bash /opt/bions/infra/vps/set-keys.sh. docs/runbooks/vps-server.md
# The keys go to /etc/bions/app.env, which only root can read. They are never shown, and never an argument of a command.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
fail() { echo "Stopped: $1 Nothing was changed." >&2; exit 1; }
set -a; . /etc/bions/release.env; set +a

try=$(mktemp -d)
trap 'rm -rf "$try"' EXIT
cp "$BIONS_RUN_DIR/app.env" "$try/app.env"

drop() { sed -i "/^$1=/d" "$try/app.env"; }
put() {
  [[ "$2" != *"'"* ]] || fail "$1 must not contain a single quote (')."
  drop "$1"
  # In single quotes, so that Docker takes a \$ or # as it is.
  printf "%s='%s'\n" "$1" "$2" >> "$try/app.env"
}
secret() { read -rsp "$1: " answer; echo; }

echo "Press Enter to leave a part as it is."
echo
echo "1. The AI assistant. A key from https://aistudio.google.com/apikey"
echo "   On Google's free tier the questions are used to improve Google's products. Real customers need a paid key."
secret "   Gemini API key (you will not see it)"
[[ -z "$answer" ]] || put GEMINI_API_KEY "$answer"

echo
echo "2. Real e-mail. Gmail: smtp.gmail.com with an app password from https://myaccount.google.com/apppasswords"
read -rp "   Mail server, for example smtp.gmail.com: " host
if [[ -n "$host" ]]; then
  read -rp "   Port [465]: " port
  port=${port:-465}
  read -rp "   User name (for Gmail your whole address): " user
  secret "   Password (you will not see it)"
  password=$answer
  # Google shows an app password in four groups; the spaces are not part of it.
  [[ "$host" != smtp.gmail.com ]] || password=${password// /}
  [[ -n "$user" && -n "$password" ]] || fail "the user name or the password is empty."
  read -rp "   Sender address [$user]: " sender
  sender=${sender:-$user}
  [[ "$sender" =~ ^[^[:space:]\<\>@]+@[^[:space:]\<\>@]+$ ]] || fail "the sender is not an e-mail address."
  read -rp "   Send a test message to [$sender]: " to
  export TEST_MESSAGE_TO=${to:-$sender}
  put SMTP_HOST "$host"
  put SMTP_PORT "$port"
  put SMTP_USER "$user"
  put SMTP_PASSWORD "$password"
  put MAIL_FROM "BIONS Simulasi <$sender>"
  # 465 is encrypted from the start; every other port must switch to encryption before the password goes out.
  drop SMTP_SECURE; drop SMTP_REQUIRE_TLS
  if [[ "$port" == 465 ]]; then put SMTP_SECURE true; else put SMTP_REQUIRE_TLS true; fi
fi

if cmp -s "$try/app.env" "$BIONS_RUN_DIR/app.env"; then echo "Nothing entered, so nothing changed."; exit 0; fi
echo
echo "Trying them…"
BIONS_RUN_DIR=$try docker compose run --rm -T --no-deps -e TEST_MESSAGE_TO setup scripts/check-keys.js || fail "see the line above."
cat "$try/app.env" > "$BIONS_RUN_DIR/app.env"

echo
echo "They work. The site starts with them now; this takes about two minutes."
bash release.sh
echo "Ready: $SITE_ORIGIN"
