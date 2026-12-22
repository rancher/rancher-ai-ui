#!/bin/bash

# Print the e2e group names from the groups file as a JSON array, for a GitHub Actions matrix.
# Warns and fails if a spec under cypress/e2e/tests (except setup and global-ui) is in no group,
# so CI would never run it, or in more than one.
#
# Works with bash 3.2 (macOS default): group globs are matched by converting them to regexes
# instead of expanding them with `globstar`.
#
# Usage: e2e-groups.sh <groups.json>

set -euo pipefail

GROUPS_FILE=$1

# Specs that are not run through the groups: setup runs first in every job, global-ui is the
# screenshot suite (skipped by `yarn e2e` too)
EXCLUDED_DIRS='^cypress/e2e/tests/(setup|global-ui)/'

# Anchored regex matching the same paths as a Cypress spec glob: `**/` is zero or more
# directories, `*` and `?` never match `/`
glob_to_regex() {
  local glob=$1 regex='' i=0 c

  while [ "$i" -lt "${#glob}" ]; do
    c=${glob:$i:1}
    if [ "${glob:$i:3}" = '**/' ]; then
      regex="$regex(.*/)?"
      i=$((i + 3))
      continue
    elif [ "${glob:$i:2}" = '**' ]; then
      regex="$regex.*"
      i=$((i + 2))
      continue
    fi
    case "$c" in
      '*') regex="$regex[^/]*" ;;
      '?') regex="$regex[^/]" ;;
      [a-zA-Z0-9/_-]) regex="$regex$c" ;;
      *) regex="$regex[$c]" ;;
    esac
    i=$((i + 1))
  done

  printf '^%s$\n' "$regex"
}

# One regex per group pattern, duplicates kept
regexes=()
while read -r pattern; do
  regexes+=("$(glob_to_regex "$pattern")")
done < <(jq -r '.[][]' "$GROUPS_FILE")

failed=0

while read -r spec; do
  if [[ "$spec" =~ $EXCLUDED_DIRS ]]; then
    continue
  fi

  count=0
  for regex in ${regexes[@]+"${regexes[@]}"}; do
    if [[ "$spec" =~ $regex ]]; then
      count=$((count + 1))
    fi
  done

  if [ "$count" -eq 0 ]; then
    echo "::warning file=$spec::$spec is not in any group of $GROUPS_FILE, so CI would never run it" >&2
    failed=1
  elif [ "$count" -gt 1 ]; then
    echo "::warning file=$spec::$spec is in more than one group of $GROUPS_FILE, so CI would run it twice" >&2
    failed=1
  fi
done < <(find cypress/e2e/tests -type f -name '*.spec.ts' | LC_ALL=C sort)

if [ "$failed" -ne 0 ]; then
  echo "Add each spec above to exactly one group in $GROUPS_FILE" >&2
  exit 1
fi

jq -c 'keys_unsorted' "$GROUPS_FILE"
