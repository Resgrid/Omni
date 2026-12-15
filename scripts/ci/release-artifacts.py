import hashlib
import json
import os
from pathlib import Path

mappings = (
    ("ios-appstore.ipa", "ios"), (".aab", "android"),
    ("-web.zip", "web"), (".exe", "electron"), (".dmg", "electron"), (".AppImage", "electron"),
)

artifacts = []
variant = os.environ["VARIANT"]
version = os.environ["VERSION"]
release_dir = Path("release")
if release_dir.is_dir():
    for artifact in sorted(release_dir.iterdir()):
        platform = next((platform for suffix, platform in mappings if artifact.name.endswith(suffix)), None)
        if not artifact.is_file() or platform is None:
            continue
        with artifact.open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        artifacts.append(dict(name=artifact.name, variant=variant, platform=platform,
                              version=version, digest="sha256:" + digest))

tags_file = Path("artifacts/meta/tags.txt")
digest_file = Path("artifacts/meta/digest.txt")
if tags_file.is_file():
    tags = [line.strip() for line in tags_file.read_text(encoding="utf-8").splitlines() if line.strip()]
    docker_digest = digest_file.read_text(encoding="utf-8").strip() if digest_file.is_file() else None
    if tags:
        image = tags[0].split(":", 1)[0]
        entry = dict(name=f"docker-{variant}", variant=variant, platform="web", version=version, registry=image)
        if docker_digest and docker_digest.startswith("sha256:"):
            entry["digest"] = docker_digest
        artifacts.append(entry)

Path("release-artifacts.json").write_text(json.dumps(artifacts), encoding="utf-8")
