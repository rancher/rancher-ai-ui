#!/bin/bash

# Print the e2e group names from the groups file as a JSON array, for a GitHub Actions matrix.
# Warns and fails if a spec under cypress/e2e/tests (except setup and global-ui) is in no group,
# so CI would never run it, or in more than one.
#
# Usage: e2e-groups.sh <groups.json>

set -euo pipefail
shopt -s globstar nullglob

GROUPS_FILE=$1

# Specs that are not run through the groups: setup runs first in every job, global-ui is the
# screenshot suite (skipped by `yarn e2e` too)
EXCLUDED_DIRS='^cypress/e2e/tests/(setup|global-ui)/'

# Every spec matched by any group pattern, one line per match (duplicates kept)
matched=$(jq -r '.[][]' "$GROUPS_FILE" | while read -r pattern; do
  # Unquoted on purpose so the pattern expands as a glob
  printf '%s\n' $pattern
done)

failed=0

for spec in cypress/e2e/tests/**/*.spec.ts; do
  if [[ "$spec" =~ $EXCLUDED_DIRS ]]; then
    continue
  fi

  count=$(grep -cxF "$spec" <<< "$matched" || true)

  if [ "$count" -eq 0 ]; then
    echo "::warning file=$spec::$spec is not in any group of $GROUPS_FILE, so CI would never run it" >&2
    failed=1
  elif [ "$count" -gt 1 ]; then
    echo "::warning file=$spec::$spec is in more than one group of $GROUPS_FILE, so CI would run it twice" >&2
    failed=1
  fi
done

if [ "$failed" -ne 0 ]; then
  echo "Add each spec above to exactly one group in $GROUPS_FILE" >&2
  exit 1
fi

jq -c 'keys_unsorted' "$GROUPS_FILE"
