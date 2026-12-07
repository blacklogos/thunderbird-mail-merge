#!/usr/bin/env bash
# Build package/mail-merge.xpi from src/ and refuse to ship a broken one.
# (A 0-byte manifest once shipped and Thunderbird rejected it as "corrupt".)
set -euo pipefail
cd "$(dirname "$0")/.."

python3 - <<'EOF'
import json, sys
m = json.load(open("src/manifest.json"))
for key in ("manifest_version", "name", "version", "background", "permissions"):
    if key not in m:
        sys.exit(f"manifest.json missing {key}")
print(f"manifest ok: {m['name']} {m['version']}")
EOF

for f in src/background.js src/ui/merge.js; do
  bun build "$f" --target browser --outdir "${TMPDIR:-/tmp}/mail-merge-parse" >/dev/null
done
echo "parse ok"

# Stamp the version into the stylesheet URL so an updated add-on never shows a cached merge.css.
VER=$(python3 -c "import json; print(json.load(open('src/manifest.json'))['version'])")
sed -i "" -E "s/merge\.css\?v=[^\"]*/merge.css?v=$VER/" src/ui/merge.html

mkdir -p package
rm -f package/mail-merge.xpi
(cd src && zip -qr -X ../package/mail-merge.xpi . -x '.*' -x '*/.*')

# Read the manifest back out of the archive: this is what Thunderbird will see.
unzip -p package/mail-merge.xpi manifest.json | python3 -c "import json,sys; print('xpi manifest version', json.load(sys.stdin)['version'])"
ls -l package/mail-merge.xpi | awk '{print "xpi", $5, "bytes"}'
