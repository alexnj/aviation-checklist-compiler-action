#!/usr/bin/env bash
# Works out the release for the commit checked out, from the commits since the
# last release, and prints it as GitHub outputs:
#
#   version=v1.4.0    the new tag
#   major=v1          the major tag that moves to it
#   previous=v1.3.2   the last release, empty for the first
#
# It prints nothing when there's nothing to release: the commit is already
# part of a release, or nothing since the last one changes what the action
# runs (workflows, tests, docs).
#
# The part raised comes from the commits' messages, as Conventional Commits
# reads them: `feat!:` or `BREAKING CHANGE` raises the major, `feat:` the
# minor, anything else the patch. An argument of patch, minor or major raises
# that part whatever the commits say; auto, or none, reads them.
set -euo pipefail

bump="${1:-auto}"
case "$bump" in auto | patch | minor | major) ;; *)
  echo "next-version.sh: unknown bump '$bump' (auto, patch, minor or major)" >&2
  exit 2
  ;;
esac

previous="$(git tag --list 'v[0-9]*.[0-9]*.[0-9]*' --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -n1 || true)"

if [ -z "$previous" ]; then
  echo "No release yet: this is the first, v1.0.0." >&2
  echo "version=v1.0.0"
  echo "major=v1"
  echo "previous="
  exit 0
fi

# Already released, as that tag or as part of a later one (CI on a newer
# commit can finish first).
if git merge-base --is-ancestor HEAD "$previous"; then
  echo "$(git rev-parse --short HEAD) is already part of $previous: nothing to release." >&2
  exit 0
fi

# Paths that don't change what a workflow using the action runs.
changed="$(git diff --name-only "$previous" HEAD -- . \
  ':(exclude).github/**' ':(exclude)test/**' ':(exclude)*.md' \
  ':(exclude)LICENSE' ':(exclude).gitignore' ':(exclude)verify_action_local.sh')"
if [ -z "$changed" ] && [ "$bump" = auto ]; then
  echo "Nothing since $previous changes the action itself: nothing to release." >&2
  exit 0
fi

if [ "$bump" = auto ]; then
  bump=patch
  breaking_subject='^[a-zA-Z]+(\([^)]*\))?!:'
  breaking_footer=$'(^|\n)BREAKING[ -]CHANGE:'
  feature='^feat(\([^)]*\))?:'
  # Each commit's whole message, the commits split by NULs.
  while IFS= read -r -d "" message || [ -n "$message" ]; do
    subject="${message%%$'\n'*}"
    if [[ "$subject" =~ $breaking_subject ]] || [[ "$message" =~ $breaking_footer ]]; then
      bump=major
      break
    fi
    if [[ "$subject" =~ $feature ]]; then
      bump=minor
    fi
  done < <(git log -z --format=%B "$previous..HEAD")
fi

IFS=. read -r major minor patch <<<"${previous#v}"
case "$bump" in
  major) major=$((major + 1)) minor=0 patch=0 ;;
  minor) minor=$((minor + 1)) patch=0 ;;
  patch) patch=$((patch + 1)) ;;
esac

echo "$previous -> v$major.$minor.$patch ($bump)" >&2
echo "version=v$major.$minor.$patch"
echo "major=v$major"
echo "previous=$previous"
