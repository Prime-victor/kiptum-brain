#!/bin/sh
# Two-way sync between the Obsidian vault on an Android phone and its GitHub repo.
# Run inside Ubuntu (proot-distro) with phone storage visible: sh phone-sync.sh
# Commits phone edits, merges what the bot pushed, then pushes. Never force-pushes.
V=${VAULT:-/sdcard/Documents/kiptum-brain-vault}
fail() { echo "SYNC FAILED: $1"; exit 1; }
[ -d "$V/.git" ] || fail "no vault at $V"
# Phone storage has no Unix owners or file modes, so tell git to ignore both.
# Android may resolve /sdcard to another path (/mnt/sdcard), so trust both names.
R=$(cd "$V" && /bin/pwd -P) || fail "cannot open $V"
g() { git -c safe.directory="$V" -c safe.directory="$R" -c core.fileMode=false -C "$V" "$@"; }
[ ! -e "$V/.git/MERGE_HEAD" ] || fail "an earlier merge is unfinished"

# No git identity on this device? Reuse the last commit's author.
n=$(g config user.name || g log -1 --format=%an)
e=$(g config user.email || g log -1 --format=%ae)

g add -A || fail "could not read the vault"
if ! g diff --cached --quiet; then
  g -c user.name="$n" -c user.email="$e" commit -q -m "Phone edits $(date '+%Y-%m-%d %H:%M')" || fail "could not commit"
fi
g fetch -q || fail "could not reach GitHub (your edits are saved on the phone)"
if ! g -c user.name="$n" -c user.email="$e" merge -q --no-edit '@{u}'; then
  files=$(g diff --name-only --diff-filter=U)
  g merge --abort 2>/dev/null
  fail "could not merge; both copies kept. Conflicting notes: ${files:-none, see the message above}"
fi
g push -q || fail "could not push; run it again"
echo "SYNCED: $(g log -1 --format='%h %s')"
