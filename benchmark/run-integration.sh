#!/bin/bash
set -euo pipefail

# Integration test runner — uses Claude Code to test the app end-to-end
# Usage: ./benchmark/run-integration.sh

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# Ensure results directory exists
mkdir -p "$PROJECT_DIR/benchmark/results"

# Check if app is running (TCP check — works even without UI files)
if ! nc -z localhost 3000 2>/dev/null; then
  echo "Error: App not running on port 3000"
  echo "Start it with: bun run src/index.ts"
  exit 1
fi

# Read MODEL_NAME from .env if it exists, so the test can report it
if [ -f "$PROJECT_DIR/.env" ]; then
  export MODEL_NAME=$(grep -s '^MODEL_NAME=' "$PROJECT_DIR/.env" | cut -d= -f2-)
fi

echo "App is running. Starting integration tests via Claude Code..."
echo ""

# Run tests via Claude Code
cd "$PROJECT_DIR"
claude -p --dangerously-skip-permissions "$(cat benchmark/integration-test.md)"
