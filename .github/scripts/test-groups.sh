#!/bin/bash

# Print the group names of a test groups file as a JSON array, for a GitHub Actions matrix.
# Warns and fails if a test file matched by `specs` (and not by `exclude`) is in no group, so CI
# would never run it, or in more than one.
#
# Groups file format (globs relative to the repository root, `**/` is zero or more directories):
#   {
#     "specs":   "<glob of all the test files>",
#     "exclude": ["<glob of test files not run through the groups>", ...],
#     "groups":  { "<group name>": ["<glob>", ...], ... }
#   }
#
# Works with bash 3.2 (macOS default): globs are matched by converting them to regexes instead of
# expanding them with `globstar`.
#
# Usage: test-groups.sh <groups.json>

set -euo pipefail

GROUPS_FILE=$1

# Anchored regex matching the same paths as a glob: `**/` is zero or more directories, `**` is
# anything, `*` and `?` never match `/`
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

matches_any() {
  local path=$1 regex
  shift

  for regex in "$@"; do
    if [[ "$path" =~ $regex ]]; then
      return 0
    fi
  done

  return 1
}

specs_regex=$(glob_to_regex "$(jq -r '.specs' "$GROUPS_FILE")")

exclude_regexes=()
while read -r pattern; do
  exclude_regexes+=("$(glob_to_regex "$pattern")")
done < <(jq -r '.exclude // [] | .[]' "$GROUPS_FILE")

# One regex per group pattern, duplicates kept
group_regexes=()
while read -r pattern; do
  group_regexes+=("$(glob_to_regex "$pattern")")
done < <(jq -r '.groups[][]' "$GROUPS_FILE")

failed=0

# Tracked and new (not ignored) files, so a test file that isn't committed yet is checked too
while read -r spec; do
  if ! [[ "$spec" =~ $specs_regex ]] || matches_any "$spec" ${exclude_regexes[@]+"${exclude_regexes[@]}"}; then
    continue
  fi

  count=0
  for regex in ${group_regexes[@]+"${group_regexes[@]}"}; do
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
done < <(git ls-files --cached --others --exclude-standard | LC_ALL=C sort -u)

if [ "$failed" -ne 0 ]; then
  echo "Add each test file above to exactly one group in $GROUPS_FILE" >&2
  exit 1
fi

jq -c '.groups | keys_unsorted' "$GROUPS_FILE"
