#!/bin/sh
set -eu
lab=$(mktemp -d)
echo "Disposable repository at $lab"
cd "$lab"
git init -b main
git config user.name Lab
git config user.email lab@example.org
git commit --allow-empty -m base
git switch -c experiment
git commit --allow-empty -m experiment
target=$(git rev-parse HEAD)
git switch main
git branch -D experiment
gitrescue branches
gitrescue recover branch "$target" --branch saved --dry-run
