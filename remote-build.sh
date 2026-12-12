#!/usr/bin/env bash
# Ask the build laptop for work from anywhere, through GitHub (see build-watcher.ps1 in the build tools folder).
#   remote-build.sh quick     ask for: full, quick, build, test, check or status (test: all tests only, no build or upload)
#   remote-build.sh result    show the last status the build laptop posted
# Google Play releases (SPEC-115, 9 Dec 2026; play-release.mjs on the laptop):
# Play review rule (the PM, 12 Dec 2026): every build goes to internal testing ONLY, by itself. Google reviews closed
# testing, Early access, open testing and production, and every new send there restarts the review. So:
#   remote-build.sh closed 0.6.260 0.6.260       closed testing (alpha): the version's build from internal testing, the
#                                                 day's one send (the newest build carries the day's changes); typed twice
#   remote-build.sh internal 0.6.260             internal testing again for a build held back while a review ran
#   Every save asks Google to refuse it while a review is in progress ("PLAY QUEUED": nothing sent). closed, earlyaccess,
#   opentest and production get one send a Toronto day. Only for a crash or safety fix (the release note says so), or on
#   Nicola's yes, add at the end:  override crash | override safety | override nicola
#   remote-build.sh earlyaccess 0.6.260 0.6.260  Early access (SPEC-135, 10 Dec 2026, before the first production release):
#                                                 the version's build to the Early access track, every country, only on
#                                                 Nicola's word ("early access X"); typed twice
#   remote-build.sh opentest 0.6.260 0.6.260     open testing (SPEC-134, 10 Dec 2026): the version's build to every country,
#                                                 no tester cap, only on Nicola's word ("open test X"); typed twice
#   remote-build.sh production 0.6.260 0.6.260   production, only on Nicola's word for that version in the chat, and only
#                                                 after 7 days on Early access (the first release, to everyone) or on open
#                                                 testing (later ones, 20% first).
#                                                 The version is typed twice (asked again here when only one is given).
#   remote-build.sh pause | resume                halt or continue the production rollout
#   remote-build.sh complete [early]              production to 100% (refused before the 2-day wait unless "early")
#   remote-build.sh listing                       store words only (SPEC-153: the pictures on Google Play are left alone)
#   remote-build.sh listing pictures [SEND PICTURES] [oldpicturesok]
#                                                 store words AND pictures, only after the owner has looked at
#                                                 assets/store/listing/contact-sheet.png on main and typed SEND PICTURES
#                                                 (asked here when not given); the laptop checks the pictures first
#   remote-build.sh datasafety                    Data safety answers (only after an approved spec)
#   remote-build.sh playstatus                    what is on each Play track, and every track name Google lists (changes nothing)
#   remote-build.sh quality                       Google Play quality check now: memory (Android vitals) and DEX size
#                                                 against the limits of 15 Feb 2027 (changes nothing; weekly by itself)
# Run it in any clone of the repository that can push to GitHub. It does not touch main or the files in the folder.
# Guard (18 Nov 2026): full, quick and build are refused unless main on GitHub is exactly the commit checked out here.
set -euo pipefail
word="${1:-result}"
if [ "$word" = "result" ]; then
  git fetch --quiet origin build-status
  git show FETCH_HEAD:status.txt
  exit 0
fi
case "$word" in full|quick|build|test|check|status|internal|closed|earlyaccess|opentest|production|pause|resume|complete|listing|datasafety|playstatus|quality) ;;
  *) echo "Use: full, quick, build, test, check, status, internal, closed, earlyaccess, opentest, production, pause, resume, complete, listing, datasafety, playstatus, quality or result" >&2; exit 2 ;; esac
# Play review rule (12 Dec 2026): "override crash|safety|nicola" is taken out here and sent at the end
over=""; rest=()
for ((i = 2; i <= $#; i++)); do
  w="${!i}"
  if [ "$w" = "override" ]; then
    j=$((i + 1)); o="${!j:-}"
    case "$o" in crash|safety|nicola) ;; *) echo "NOT ASKED: override takes crash, safety or nicola (got ${o:-nothing})." >&2; exit 3 ;; esac
    case "$word" in closed|earlyaccess|opentest|production|pause|resume|complete|listing) ;; *) echo "NOT ASKED: override is not used with $word." >&2; exit 3 ;; esac
    over=" override $o"; i=$j
  else rest+=("$w"); fi
done
set -- "$word" ${rest[@]+"${rest[@]}"}
if [ -n "$over" ]; then echo "Override${over#* override}: Google may cancel and restart a review in progress. Use it only for a crash or safety fix (the release note says so) or on Nicola's yes, and log it in the CHANGELOG release section."; fi
here=""
case "$word" in full|quick|build)
  here=$(git rev-parse HEAD)
  there=$(git ls-remote origin refs/heads/main | cut -f1)
  if [ -z "$there" ]; then echo "NOT ASKED: could not read main on GitHub." >&2; exit 3; fi
  if [ "$here" != "$there" ]; then
    echo "NOT ASKED: main on GitHub is ${there:0:7}, but this folder is at ${here:0:7}." >&2
    echo "The laptop would build ${there:0:7}. Push first (or update this folder), then ask again." >&2
    exit 3
  fi
  if [ -n "$(git status --porcelain --untracked-files=no)" ]; then echo "NOT ASKED: this folder has changes that are not committed." >&2; exit 3; fi
  ;;
esac
args=""
case "$word" in
  closed|earlyaccess|opentest|production)
    v="${2:-}"; again="${3:-}"
    if [ -z "$again" ] && [ -t 0 ]; then read -r -p "Type the version again to put $v on $word: " again; fi
    if ! [[ "$v" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then echo "NOT ASKED: give the version, e.g. $word 0.6.260 0.6.260" >&2; exit 3; fi
    if [ "$v" != "$again" ]; then echo "NOT ASKED: the version was not typed back the same ($v and ${again:-nothing})." >&2; exit 3; fi
    args="$v $again" ;;
  listing)   # SPEC-153 (11 Dec 2026)
    if [ -z "${2:-}" ]; then args=""
    elif [ "${2:-}" = "pictures" ]; then
      old=""; typed=""
      for w in "${@:3}"; do if [ "$w" = "oldpicturesok" ]; then old=" oldpicturesok"; else typed="${typed:+$typed }$w"; fi; done
      sheet="https://github.com/carecentrale/free-game-vitale/blob/main/assets/store/listing/contact-sheet.png"
      if [ -z "$typed" ] && [ -t 0 ]; then echo "Look at the contact sheet first: $sheet"; read -r -p "Type SEND PICTURES to send the store words and pictures: " typed; fi
      if [ "$typed" != "SEND PICTURES" ]; then echo "NOT ASKED: SEND PICTURES was not typed (contact sheet: $sheet)." >&2; exit 3; fi
      args="pictures SEND PICTURES$old"
    else echo "NOT ASKED: listing takes nothing (words only) or: pictures SEND PICTURES" >&2; exit 3; fi ;;
  complete)
    if [ -n "${2:-}" ] && [ "${2:-}" != "early" ]; then echo "NOT ASKED: complete takes nothing, or the word early" >&2; exit 3; fi
    args="${2:-}" ;;
  internal)
    v="${2:-}"
    if ! [[ "$v" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then echo "NOT ASKED: give the version, e.g. internal 0.6.260" >&2; exit 3; fi
    args="$v" ;;
esac
args="${args}${over}"; args="${args# }"
line="$word${args:+ $args} $(date -u +%Y%m%dT%H%M%SZ)"
blob=$(printf '%s\n' "$line" | git hash-object -w --stdin)
# 3 Dec 2026: a one-line vercel.json so this commit creates no Vercel deployment. The watcher reads request.txt only.
vblob=$(printf '{ "git": { "deploymentEnabled": false } }\n' | git hash-object -w --stdin)
tree=$(printf '100644 blob %s\trequest.txt\n100644 blob %s\tvercel.json\n' "$blob" "$vblob" | git mktree)
commit=$(git -c user.name=remote-build -c user.email=remote-build@localhost commit-tree "$tree" -m "Build request: $line")
git push --quiet --force origin "$commit:refs/heads/build-remote"
echo "Asked the build laptop for: $line${here:+ (main is ${here:0:7})}"
echo "It looks about once a minute. Then: remote-build.sh result"
