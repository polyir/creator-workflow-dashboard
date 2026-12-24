#!/bin/zsh
# Run the dashboard as a macOS launchd service that starts at login and restarts on crash.
# usage: dashboardctl.sh install|on|off|toggle|status|open
APP=${0:A:h:h}
LABEL=com.creator-studio.dashboard
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"
PORT=${PORT:-4747}
is_on() { launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1 }
up()    { curl -s -m 2 -o /dev/null "http://localhost:$PORT/" }
install() {
  mkdir -p "$APP/.logs" "$HOME/Library/LaunchAgents"
  cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$(command -v node)</string><string>$APP/server.mjs</string></array>
  <key>EnvironmentVariables</key><dict><key>PORT</key><string>$PORT</string></dict>
  <key>WorkingDirectory</key><string>$APP</string>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$APP/.logs/server.log</string>
  <key>StandardErrorPath</key><string>$APP/.logs/server.log</string>
</dict></plist>
EOF
}
on()  { [[ -f "$PLIST" ]] || install; is_on || launchctl bootstrap "$DOMAIN" "$PLIST"; launchctl kickstart "$DOMAIN/$LABEL" 2>/dev/null
        for i in {1..20}; do up && break; sleep 0.5; done }
off() { is_on && launchctl bootout "$DOMAIN/$LABEL"; true }
case "$1" in
  install) install; on ;;
  on) on ;;
  off) off ;;
  toggle) if is_on; then off; else on; fi ;;
  open) on; open "http://localhost:$PORT/" ;;
  status) ;;
  *) echo "usage: $0 install|on|off|toggle|status|open"; exit 2 ;;
esac
if is_on && up; then echo on; elif is_on; then echo starting; else echo off; fi
