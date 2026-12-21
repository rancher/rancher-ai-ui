#!/bin/bash

# Re-run the failed e2e group jobs of a `Tests` workflow run.
# Does nothing when a non-e2e job (unit tests, lint...) failed too: those won't fix themselves.
#
# Usage: retry-e2e-groups.sh <RUN_ID> <ATTEMPT>
# Requires GH_TOKEN and GH_REPO in the environment.

set -euo pipefail

RUN_ID=$1
ATTEMPT=$2

failed=$(gh run view "$RUN_ID" --attempt "$ATTEMPT" --json jobs \
  --jq '.jobs[] | select(.conclusion == "failure") | .name')

echo "Failed jobs in attempt $ATTEMPT:"
echo "$failed"

if echo "$failed" | grep -qv '^e2e ('; then
  echo "Not retrying: a non-e2e job failed"
  exit 0
fi

echo "Re-running the failed e2e groups (attempt $((ATTEMPT + 1)) of 3)"
gh run rerun "$RUN_ID" --failed
