import json
import os
import re
import subprocess
from pathlib import Path


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


variant = os.environ["VARIANT"]
tag = os.environ.get("TAG")
head = os.environ["GITHUB_SHA"]
explicit_base = os.environ.get("CHANGE_BASE_TAG")
tags = [explicit_base] if explicit_base else git("tag", "--list", f"{variant}-v*", "--sort=-version:refname").splitlines()
base = next((t for t in tags if t != tag and subprocess.run(
    ["git", "merge-base", "--is-ancestor", t, head], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
).returncode == 0), None)
range_spec = f"{base}..{head}" if base else head
commits = git("log", "--no-merges", "--format=%H", "-n", "201", range_spec).splitlines()
variants = {"responder", "unit", "ic", "dispatch", "bigboard"}
changes = []
for commit in reversed(commits[:200]):
    paths = git("diff-tree", "--root", "--no-commit-id", "--name-only", "-r", commit).splitlines()
    targets = set()
    shared = False
    for path in paths:
        matched = re.match(r"apps/omni/variants/([^/]+)/", path)
        if matched and matched.group(1) in variants:
            targets.add(matched.group(1))
        elif path.startswith(("packages/", "apps/omni/", "apps/desktop/")):
            shared = True
    if not shared and not targets:
        continue
    text = git("show", "-s", "--format=%s", commit)
    body = git("show", "-s", "--format=%B", commit)
    revert = re.search(r"This reverts commit ([0-9a-f]{40})", body)
    pr_match = re.search(r"\(#(\d+)\)\s*$", text)
    change_key = f"Omni/{pr_match.group(1)}" if pr_match else commit
    changes.append(dict(key=change_key, text=text, variants=sorted(targets), shared=shared,
                        reverts=revert.group(1) if revert else None))
inventory = dict(
    baseCommit=git("rev-parse", f"{base}^{{commit}}") if base else None,
    changesTruncated=len(commits) > 200 or bool(explicit_base and not base),
    changes=changes,
)
Path("release-changes.json").write_text(json.dumps(inventory), encoding="utf-8")
