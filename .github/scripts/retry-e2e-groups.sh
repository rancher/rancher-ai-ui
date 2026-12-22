#!/bin/bash

# Re-run the e2e group jobs of a `Tests` workflow run that failed to install their environment
# (k3s, Rancher, AI agent, extension): the `Run e2e tests` step failed before Cypress ran.
#
# Does nothing when any other job failed, or when an e2e group failed its specs (its
# `Check Cypress results` step failed): Cypress already retried those tests, and re-running the
# group on a fresh install would hide a flaky or broken spec.
#
# Usage: retry-e2e-groups.sh <RUN_ID> <ATTEMPT>
# Requires GH_TOKEN and GH_REPO in the environment.

set -euo pipefail

RUN_ID=$1
ATTEMPT=$2

CYPRESS_STEP='Check Cypress results'

# One line per failed job: "<job name>\t<failed step names, comma separated>"
failed=$(gh run view "$RUN_ID" --attempt "$ATTEMPT" --json jobs \
  --jq '.jobs[] | select(.conclusion == "failure")
    | "\(.name)\t\([.steps[] | select(.conclusion == "failure") | .name] | join(","))"')

echo "Failed jobs in attempt $ATTEMPT (job, failed steps):"
echo "$failed"

if [ -z "$failed" ]; then
  echo "Not retrying: no failed job"
  exit 0
fi

if cut -f1 <<< "$failed" | grep -qv '^e2e ('; then
  echo "Not retrying: a non-e2e job failed"
  exit 0
fi

if cut -f2 <<< "$failed" | tr ',' '\n' | grep -qxF "$CYPRESS_STEP"; then
  echo "Not retrying: an e2e group failed its specs, see its '$CYPRESS_STEP' step"
  exit 0
fi

echo "Re-running the e2e groups whose install failed (attempt $((ATTEMPT + 1)) of 3)"
gh run rerun "$RUN_ID" --failed
