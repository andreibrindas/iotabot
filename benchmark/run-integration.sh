#!/bin/bash
set -euo pipefail

# Integration test runner — uses Claude Code to test the app end-to-end
# Usage: ./benchmark/run-integration.sh

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# Ensure results directory exists
mkdir -p "$PROJECT_DIR/benchmark/results"

# Read env vars from .env if it exists
if [ -f "$PROJECT_DIR/.env" ]; then
  export MODEL_NAME=$(grep -s '^MODEL_NAME=' "$PROJECT_DIR/.env" | cut -d= -f2-)
  export TINY_AGENT_MODEL=$(grep -s '^TINY_AGENT_MODEL=' "$PROJECT_DIR/.env" | cut -d= -f2-)
  export TINY_AGENT_BASE_URL=$(grep -s '^TINY_AGENT_BASE_URL=' "$PROJECT_DIR/.env" | cut -d= -f2-)
fi

# Defaults
TINY_AGENT_BASE_URL="${TINY_AGENT_BASE_URL:-http://localhost:1234/v1}"

# Check if app is running (TCP check — works even without UI files)
if ! nc -z localhost 3000 2>/dev/null; then
  echo "Error: App not running on port 3000"
  echo "Start it with: bun run src/index.ts"
  exit 1
fi

# Check if TinyAgent (LM Studio) is reachable
if ! curl -s --max-time 3 "${TINY_AGENT_BASE_URL}/models" > /dev/null 2>&1; then
  echo "Error: TinyAgent not reachable at ${TINY_AGENT_BASE_URL}"
  echo "Start LM Studio and load a model."
  exit 1
fi

echo "App is running. TinyAgent is reachable. Starting integration tests via Claude Code..."
echo ""

# Run tests via Claude Code
cd "$PROJECT_DIR"
claude --dangerously-skip-permissions "$(cat benchmark/integration-test.md)"
