#!/usr/bin/env bash
# Browser Control — Install Script
# Installs the daemon, scripts, and guides extension setup.
set -euo pipefail

INSTALL_DIR="${BROWSER_CONTROL_INSTALL_DIR:-$HOME/.browser-control}"
BIN_DIR="$HOME/.local/bin"
VERSION="1.0.0"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

usage() {
  cat <<EOF
Browser Control Installer v${VERSION}

Usage: install.sh [OPTIONS]

Options:
  --install-dir DIR    Installation directory (default: ~/.browser-control)
  --no-start           Don't start the daemon after installation
  --no-bin             Don't create bin symlinks
  -h, --help           Show this help
EOF
}

NO_START=false
NO_BIN=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --install-dir) INSTALL_DIR="$2"; shift 2 ;;
    --no-start) NO_START=true; shift ;;
    --no-bin) NO_BIN=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1"; usage; exit 2 ;;
  esac
done

echo -e "${GREEN}Browser Control Installer v${VERSION}${NC}"
echo ""

# ─── Determine source directory ───────────────────────────────────────

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_DIR="$(dirname "$SCRIPT_DIR")"

if [[ ! -f "$SOURCE_DIR/daemon/daemon.js" ]]; then
  echo -e "${RED}Error: Cannot find daemon source. Run this from the browser-control directory.${NC}"
  exit 1
fi

# ─── Install daemon ──────────────────────────────────────────────────

echo "Installing daemon to $INSTALL_DIR..."
mkdir -p "$INSTALL_DIR"
cp -r "$SOURCE_DIR/daemon" "$INSTALL_DIR/daemon"

# Install dependencies
cd "$INSTALL_DIR/daemon"
if command -v npm &>/dev/null; then
  npm install --production --silent 2>&1 || echo -e "${YELLOW}Warning: npm install had issues. The daemon requires 'ws' package.${NC}"
else
  echo -e "${YELLOW}Warning: npm not found. Run 'npm install' in $INSTALL_DIR/daemon manually.${NC}"
fi
cd - > /dev/null

# ─── Install scripts ──────────────────────────────────────────────────

echo "Installing scripts to $INSTALL_DIR/scripts..."
mkdir -p "$INSTALL_DIR/scripts"
for script in screenshot.sh health-check.sh session-cleanup.sh; do
  if [[ -f "$SOURCE_DIR/scripts/$script" ]]; then
    cp "$SOURCE_DIR/scripts/$script" "$INSTALL_DIR/scripts/"
    chmod +x "$INSTALL_DIR/scripts/$script"
  fi
done

# Copy diagnostics scripts
mkdir -p "$INSTALL_DIR/diagnostics"
if [[ -d "$SOURCE_DIR/diagnostics" ]]; then
  cp "$SOURCE_DIR/diagnostics/"*.sh "$INSTALL_DIR/diagnostics/" 2>/dev/null || true
  chmod +x "$INSTALL_DIR/diagnostics/"*.sh 2>/dev/null || true
fi

# ─── Create bin symlinks ──────────────────────────────────────────────

if ! $NO_BIN; then
  echo "Creating symlinks in $BIN_DIR..."
  mkdir -p "$BIN_DIR"
  ln -sf "$INSTALL_DIR/daemon/cli.js" "$BIN_DIR/browser-control"
  for script in "$INSTALL_DIR/scripts/"*; do
    local name="browser-control-$(basename "$script" .sh)"
    ln -sf "$script" "$BIN_DIR/$name"
  done
  echo -e "${GREEN}Symlinks created. Ensure $BIN_DIR is in your PATH.${NC}"
fi

# ─── Extension setup guidance ─────────────────────────────────────────

echo ""
echo -e "${YELLOW}Chrome Extension Setup:${NC}"
echo "  1. Open Chrome and go to chrome://extensions/"
echo "  2. Enable 'Developer mode' (toggle in top-right)"
echo "  3. Click 'Load unpacked' and select:"
echo "     $SOURCE_DIR/extension"
echo "  4. The extension icon should appear in your toolbar"
echo "  5. Click the icon to verify it shows 'Connected'"
echo ""

# ─── Start daemon ─────────────────────────────────────────────────────

if ! $NO_START; then
  echo "Starting daemon..."
  node "$INSTALL_DIR/daemon/cli.js" start || {
    echo -e "${RED}Failed to start daemon. Run 'browser-control start' manually.${NC}"
    exit 1
  }
  echo -e "${GREEN}Daemon started successfully.${NC}"

  # Quick health check
  sleep 1
  if curl -sf "$DAEMON_URL/health" > /dev/null 2>&1; then
    echo -e "${GREEN}Daemon is healthy.${NC}"
  else
    echo -e "${YELLOW}Daemon may still be starting. Run 'browser-control status' to check.${NC}"
  fi
else
  echo "Skipping daemon start (--no-start)."
  echo "Start manually with: browser-control start"
fi

echo ""
echo -e "${GREEN}Installation complete!${NC}"
echo ""
echo "Quick commands:"
echo "  browser-control status      Check daemon status"
echo "  browser-control logs -f     Follow daemon logs"
echo "  health-check.sh           Check overall health"
echo ""
echo "API endpoint: http://127.0.0.1:10087/command"
echo "Docs: $INSTALL_DIR/README.md"
