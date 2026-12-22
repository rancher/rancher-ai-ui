#!/bin/bash

# Re-run the failed jobs of a workflow run that failed before running their tests, e.g. because the
# test environment could not be installed.
#
# Does nothing when a failed job is not one of the jobs to retry (name starting with <JOB_PREFIX>),
# or when one of them failed its tests (its <TESTS_STEP> step failed): the test runner already
# retries failing tests, and re-running the job on a fresh environment would hide a flaky or
# broken test.
#
# Usage: retry-failed-jobs.sh <RUN_ID> <ATTEMPT> <JOB_PREFIX> <TESTS_STEP>
# Requires GH_TOKEN and GH_REPO in the environment.

set -euo pipefail

RUN_ID=$1
ATTEMPT=$2
JOB_PREFIX=$3
TESTS_STEP=$4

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

if cut -f1 <<< "$failed" | awk -v prefix="$JOB_PREFIX" 'index($0, prefix) != 1 { other = 1 } END { exit !other }'; then
  echo "Not retrying: a job not starting with '$JOB_PREFIX' failed"
  exit 0
fi

if cut -f2 <<< "$failed" | tr ',' '\n' | grep -qxF "$TESTS_STEP"; then
  echo "Not retrying: a job failed its tests, see its '$TESTS_STEP' step"
  exit 0
fi

echo "Re-running the jobs that failed before their tests (attempt $((ATTEMPT + 1)))"
gh run rerun "$RUN_ID" --failed
