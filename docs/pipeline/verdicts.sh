#!/bin/bash
# shellcheck disable=SC2016  # single-quoted jq programs are expanded later on purpose
# usage: verdicts.sh PR
# Prints the PR head, the latest reviewer and QA verdicts with the head each names,
# commits since the review, CI on the head, authorship, and a last line
# `MERGEABLE: yes|no (<reasons>)`. Exit 0 if mergeable, 1 if not (including any
# gh/API error: the gate fails closed), 2 on bad input.
# Read-only. GitHub REST API only (`gh api`; no GraphQL, no `gh pr`), so it runs on
# the Mac and in cloud sessions alike. Works from any directory (REPO overrides the repo).
#
# Only reviews/comments by karthik24iyer count; DISMISSED and PENDING reviews never do.
# Mergeable iff: the latest verdict-like review/comment is exactly
# `VERDICT: APPROVE` + `Head: <sha S_r>` (a malformed latest one is a no, never a
# fall-back to an older one); the latest QA-like one is exactly
# `QA: PASS` + `Head: <current head>`; every commit (old and new paths) in
# S_r..head touches only *.qa.test.ts / *.qa.spec.ts (else a delta re-review is needed); every
# check-run on the head completed as success/skipped/neutral and `CI ok` succeeded; a `Full suite` run
# (ci.yml run in full on the branch, started by the runner after QA) succeeded on the head; PR open, not draft,
# mergeable_state clean; opened by karthik24iyer from a branch in this repo (not a fork); every commit authored by karthik24iyer <karthik24iyer@gmail.com>
# and no commit message has a co-authored-by / claude-session / generated-by line.
# A rebase onto main keeps the verdicts: an APPROVE (or QA PASS) whose sha has the same own changes as the
# head (the PR's diff against main, hunk line numbers aside; QA test files aside for the review) still counts.
set -o pipefail
N=$1
[[ $N =~ ^[0-9]+$ ]] || { echo "usage: verdicts.sh PR_NUMBER" >&2; exit 2; }
REPO=${REPO:-EssenKay-Studios/Skimjob}
A=repos/$REPO
AUTHOR_NAME=karthik24iyer
AUTHOR_EMAIL=karthik24iyer@gmail.com
reasons=()
no() { reasons+=("$1"); }
# join SEP ITEMS...
join() { local sep=$1 out=$2; shift 2; for x in "$@"; do out+="$sep$x"; done; echo "$out"; }

# Any gh api failure (on any page) is a no: never fall back to partial or older data.
fatal() { echo "MERGEABLE: no ($1)"; exit 1; }

# pages PATH ITEMS FILTER: pages `repos/…/PATH?per_page=100&page=N` until an empty page and
# prints FILTER's output for every item of ITEMS (a jq path to the array: `.`, `.files`, …).
# No `gh api --paginate`: it follows the `repositories/{id}` URLs in GitHub's Link headers,
# which the cloud proxy blocks. Any error, a page without the array, or more than 100 pages returns 1.
pages() {
  local path=$1 items=$2 filter=$3 n=1 out cnt sep='?'
  [[ $path == *\?* ]] && sep='&'
  while :; do
    out=$(gh api "$A/$path${sep}per_page=100&page=$n" \
      --jq "($items | if type == \"array\" then . else error(\"not an array\") end) as \$a | (\$a | length), (\$a[] | $filter)") || return 1
    cnt=${out%%$'\n'*}
    [[ $cnt =~ ^[0-9]+$ ]] || return 1
    [ "$cnt" -gt 0 ] || return 0
    [[ $out == *$'\n'* ]] && printf '%s\n' "${out#*$'\n'}"
    n=$((n + 1)); [ $n -le 100 ] || return 1
  done
}

# REST only (gh api), so this runs anywhere gh is logged in, GraphQL or not.
prq='[.head.sha, (.draft | tostring), (.mergeable_state // "unknown"), .state, (.merged | tostring), (.mergeable | tostring), .user.login, (.head.repo.full_name // "")] | @tsv'
pr=$(gh api "$A/pulls/$N" --jq "$prq") || fatal "cannot read PR #$N"
IFS=$'\t' read -r head draft mstate state merged mable prauthor prrepo <<<"$pr"
[[ $head =~ ^[0-9a-f]{40}$ ]] || fatal "cannot read the head sha of PR #$N"
# GitHub computes mergeability lazily (mergeable null, state unknown); ask again once.
if [ "$mable" = null ] && [ "$state" = open ]; then
  sleep 3
  pr=$(gh api "$A/pulls/$N" --jq "$prq") || fatal "cannot read the merge state"
  IFS=$'\t' read -r head2 draft mstate state merged mable prauthor prrepo <<<"$pr"
  [ "$head2" = "$head" ] || fatal "head moved while reading PR #$N"
fi
if [ "$merged" = true ]; then shown=closed/merged; else shown=$state; fi
echo "PR #$N  state $shown  draft $draft  merge-state $mstate"
echo "head:   $head"
[ "$state" = open ] || no "PR is $shown"
[ "$draft" = false ] || no "PR is a draft"
[ "$prauthor" = "$AUTHOR_NAME" ] || no "PR opened by $prauthor, not $AUTHOR_NAME"
[ "$prrepo" = "$REPO" ] || no "PR branch is in ${prrepo:-an unknown repo}, not $REPO"
[ "$mstate" = clean ] || no "merge state $mstate (want clean)"

# Verdicts count only from karthik24iyer (the repo is public, so anyone can comment).
# Everyone else is ignored entirely, and so are PENDING (unsubmitted) reviews.
# Reviews and PR comments are both scanned for both kinds (an agent may post on
# the wrong channel). Each body is one kind at most, any case, leading markdown
# (* # > _ blanks) ignored: its first line starts with "verdict" or "qa"; else a
# review mentioning "verdict" anywhere, or a comment with "qa:" / "qa —" anywhere.
# Output per match: "<time>\t<kind>\t<line 1>\t<line 2>". The newest of each kind
# is used and must be in the exact format; there is no fall-back to older ones.
scan='select((.state // "") != "PENDING" and (.state // "") != "DISMISSED")
  | select(.user.login == "'"$AUTHOR_NAME"'")
  | (.body // "") as $b | ($b | gsub("\r"; "") | split("\n")) as $l
  | (if ($b | test("^[\\s\\x{feff}*#>_]*verdict"; "i")) then "verdict"
     elif ($b | test("^[\\s\\x{feff}*#>_]*qa\\b"; "i")) then "qa"
     elif $ch == "review" and ($b | test("verdict"; "i")) then "verdict"
     elif $ch == "comment" and ($b | test("\\bqa\\s*[:\u2014\u2013]"; "i")) then "qa"
     else empty end) as $k
  | [(.submitted_at // .created_at // ""), $k, $l[0], ($l[1] // "")] | @tsv'
found=$(pages "pulls/$N/reviews" . "\"review\" as \$ch | $scan") || fatal "cannot read reviews"
c=$(pages "issues/$N/comments" . "\"comment\" as \$ch | $scan") || fatal "cannot read PR comments"
found=$(printf '%s\n%s\n' "$found" "$c" | grep . | sort -s -t $'\t' -k1,1)
newest() { awk -F'\t' -v k="$1" '$2 == k { l = $3 "\t" $4 } END { print l }' <<<"$found"; }
IFS=$'\t' read -r rv1 rv2 <<<"$(newest verdict)"
IFS=$'\t' read -r qa1 qa2 <<<"$(newest qa)"
# own SHA ALL: a checksum of the changes SHA makes on top of main (compare main...SHA), with hunk line numbers
# dropped, so a rebase that doesn't change them gives the same sum. ALL=0 leaves QA test files out. Empty on any
# error, or when the compare is too big to list in full (300 files): never equal to anything.
own() {
  local out
  out=$(gh api "$A/compare/main...$1" --jq '
    if (.files | length) >= 300 then error("too many files") else . end
    | [.files[] | select('"$2"' == 1 or (.filename | test("\\.qa\\.(test|spec)\\.ts$") | not))
       | "\(.filename) \(.previous_filename // "") \(.status)\n\((.patch // "blob \(.sha)") | gsub("(?m)^@@ [^@]* @@"; "@@"))"]
    | sort | join("\n")' 2>/dev/null) || return 0
  cksum <<<"$out"
}
# same SHA1 SHA2 ALL: both make the same own changes.
same() { local a b; a=$(own "$1" "$3"); b=$(own "$2" "$3"); [ -n "$a" ] && [ "$a" = "$b" ]; }
sha_of() { [[ $1 =~ ^Head:\ ([0-9a-f]{40})[[:space:]]*$ ]] && echo "${BASH_REMATCH[1]}"; }
rsha=$(sha_of "$rv2"); qsha=$(sha_of "$qa2")
echo "review: ${rv1:-none}  @ ${rsha:-<no Head: line>}"
echo "qa:     ${qa1:-none}  @ ${qsha:-<no Head: line>}"

case "$rv1" in
  "VERDICT: APPROVE") [ -n "$rsha" ] || no "review has no 'Head: <40-char sha>' second line" ;;
  "VERDICT: CHANGES REQUESTED") rsha=; no "review is CHANGES REQUESTED" ;;
  "") rsha=; no "no reviewer verdict" ;;
  *) rsha=; no "malformed latest verdict: '${rv1:0:60}' (want 'VERDICT: APPROVE' / 'VERDICT: CHANGES REQUESTED')" ;;
esac
case "$qa1" in
  "QA: PASS")
    if [ -z "$qsha" ]; then no "QA has no 'Head: <40-char sha>' second line"
    elif [ "$qsha" != "$head" ]; then
      if same "$qsha" "$head" 1; then echo "since qa: same changes as ${qsha:0:7} (rebased onto main)"
      else no "QA PASS is for ${qsha:0:7}, head is ${head:0:7}"; fi
    fi ;;
  "QA: FAIL") no "QA is FAIL" ;;
  "") no "no QA verdict" ;;
  *) no "malformed latest QA verdict: '${qa1:0:60}' (want 'QA: PASS' / 'QA: FAIL')" ;;
esac

# Commits pushed after the reviewed sha: only QA's test files may change
# (*.qa.test.ts unit tests and *.qa.spec.ts e2e specs).
if [ -n "$rsha" ] && [ "$rsha" != "$head" ] && same "$rsha" "$head" 0; then
  echo "since review: same changes as ${rsha:0:7} (rebased onto main)"
elif [ -n "$rsha" ] && [ "$rsha" != "$head" ]; then
  # compare lists at most 250 commits: more than that is a no (total_commits check).
  cmp=$(gh api "$A/compare/$rsha...$head" \
    --jq '[.status, (.total_commits | tostring), ([.commits[].sha] | join(" "))] | @tsv' 2>/dev/null) || cmp=
  IFS=$'\t' read -r cstatus ctotal csha <<<"$cmp"
  if [ -z "$cmp" ]; then
    echo "since review: cannot compare ${rsha:0:7}...${head:0:7}"
    no "cannot compare reviewed sha ${rsha:0:7} with head: re-review needed"
  elif [ "$cstatus" != ahead ]; then
    echo "since review: reviewed sha is not an ancestor of head (${cstatus:-unknown})"
    no "reviewed sha ${rsha:0:7} is not behind head (${cstatus:-not found}): re-review needed"
  else
    bad=(); apierr=
    for c in $csha; do
      # Old and new path of every file (renames, removals too) must be a QA test file.
      if ! files=$(pages "commits/$c" .files '.filename, (.previous_filename // empty)'); then
        apierr+=" ${c:0:7}"; continue
      fi
      # A commit with no files (e.g. an empty merge) also needs a look.
      if [ -z "$files" ] || grep -qvE '\.qa\.(test|spec)\.ts$' <<<"$files"; then bad+=("${c:0:7}"); fi
    done
    n=$(wc -w <<<"$csha" | tr -d ' ')
    if [ -n "$apierr" ]; then
      echo "since review: cannot read commit(s)$apierr"
      no "cannot read commit(s)$apierr since review"
    elif [ "$ctotal" != "$n" ] || [ "$n" -eq 0 ]; then
      echo "since review: compare listed $n of ${ctotal:-?} commits"
      no "cannot list all commits since review ($n of ${ctotal:-?}): re-review needed"
    elif [ ${#bad[@]} -gt 0 ]; then
      echo "since review: $n commit(s); non-QA changes in ${bad[*]}"
      no "commits since review touch more than QA tests (${bad[*]}): delta re-review needed"
    else
      echo "since review: $n QA-test-only commit(s)"
    fi
  fi
elif [ -n "$rsha" ]; then
  echo "since review: none (review is on head)"
fi

# CI: latest check-run per name on the head.
runs=$(pages "commits/$head/check-runs" .check_runs '[.name, .status, (.conclusion // "")] | @tsv') || fatal "cannot read check-runs on head"
total=0; ciok=0; full=0; failing=(); pending=()
while IFS=$'\t' read -r name st concl; do
  [ -z "$name" ] && continue
  total=$((total + 1))
  [ "$name" = "CI ok" ] && [ "$st" = completed ] && [ "$concl" = success ] && ciok=1
  [ "$name" = "Full suite" ] && [ "$st" = completed ] && [ "$concl" = success ] && full=1
  if [ "$st" != completed ]; then pending+=("$name")
  else case "$concl" in success|skipped|neutral) ;; *) failing+=("$name ($concl)") ;; esac; fi
done <<<"$runs"
# Commit statuses too (latest per context); none is fine.
sts=$(pages "commits/$head/status" .statuses '[.context, .state] | @tsv') || fatal "cannot read commit statuses on head"
while IFS=$'\t' read -r name st; do
  [ -z "$name" ] && continue
  case "$st" in success) ;; pending) pending+=("$name (status)") ;; *) failing+=("$name (status $st)") ;; esac
done <<<"$sts"
if [ $total -eq 0 ]; then echo "ci:     no check-runs on head"; no "no CI check-runs on head"
elif [ ${#failing[@]} -eq 0 ] && [ ${#pending[@]} -eq 0 ]; then echo "ci:     green ($total check-runs)"
else
  echo "ci:     $total check-runs"
  [ ${#failing[@]} -gt 0 ] && { printf '  failing: %s\n' "${failing[@]}"; no "CI failing: $(join ", " "${failing[@]}")"; }
  [ ${#pending[@]} -gt 0 ] && { printf '  pending: %s\n' "${pending[@]}"; no "CI pending: $(join ", " "${pending[@]}")"; }
fi

# The always-on "CI ok" job (ci.yml) must exist and have succeeded: skipped, neutral, pending or missing is a no.
[ $ciok -eq 1 ] || { echo "ci:     no successful CI ok check-run"; no "CI ok check-run missing or not a success"; }
# The whole suite on the head, once QA has passed (the runner starts it: ci.yml on workflow_dispatch).
if [ $full -eq 1 ]; then echo "full:   green"; else echo "full:   none on head"; no "no full-suite run on head"; fi

# Authorship and attribution lines, every commit on the branch.
commits=$(pages "pulls/$N/commits" . '
  [.sha[0:7], "\(.commit.author.name) <\(.commit.author.email)>",
   (.commit.message | test("(?im)^\\s*(co-authored-by|claude-session|generated-by)") | tostring)] | @tsv') || fatal "cannot read the PR's commits"
[ -n "$commits" ] || fatal "no commits read for PR #$N"
badauth=(); badmsg=()
while IFS=$'\t' read -r c who attr; do
  [ -z "$c" ] && continue
  [ "$who" = "$AUTHOR_NAME <$AUTHOR_EMAIL>" ] || badauth+=("$c: $who")
  [ "$attr" = true ] && badmsg+=("$c")
done <<<"$commits"
if [ ${#badauth[@]} -eq 0 ] && [ ${#badmsg[@]} -eq 0 ]; then echo "commits: $(grep -c . <<<"$commits") ok (author $AUTHOR_NAME, no attribution lines)"
else
  [ ${#badauth[@]} -gt 0 ] && { printf 'commits: wrong author %s\n' "${badauth[@]}"; no "commits not authored by $AUTHOR_NAME <$AUTHOR_EMAIL>"; }
  [ ${#badmsg[@]} -gt 0 ] && { echo "commits: attribution lines in ${badmsg[*]}"; no "attribution lines in ${badmsg[*]}"; }
fi

if [ ${#reasons[@]} -eq 0 ]; then echo "MERGEABLE: yes"; exit 0; fi
echo "MERGEABLE: no ($(join "; " "${reasons[@]}"))"
exit 1
