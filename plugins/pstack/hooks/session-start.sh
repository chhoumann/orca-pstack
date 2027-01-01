#!/bin/sh
set -eu

# Each runtime's hooks file passes its own name.
# Literal plugin paths, so a static reader of the hooks files can follow them.
# A runtime that reads a JSON reply sets the text around the context string.
reply_head=
reply_tail=
case "${1:-}" in
  claude | codex)
    reader="${CLAUDE_PLUGIN_ROOT}/skills/setup-pstack/scripts/read-sheet.sh"
    context="${CLAUDE_PLUGIN_ROOT}/hooks/session-start-context.md"
    ;;
  antigravity)
    reader="${PLUGIN_ROOT}/skills/setup-pstack/scripts/read-sheet.sh"
    context="${PLUGIN_ROOT}/hooks/session-start-context.md"
    # Antigravity injects each step's text as a system message.
    reply_head='{"injectSteps":[{"systemMessage":{"systemMessage":'
    reply_tail='}}]}'
    ;;
  devin)
    reader="${CLAUDE_PLUGIN_ROOT}/skills/setup-pstack/scripts/read-sheet.sh"
    context="${CLAUDE_PLUGIN_ROOT}/hooks/session-start-context.md"
    # Devin injects SessionStart context only from this JSON on stdout.
    reply_head='{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":'
    reply_tail='}}'
    ;;
  opencode)
    # hooks/opencode.mjs sets PLUGIN_ROOT and appends the text to the system prompt.
    reader="${PLUGIN_ROOT}/skills/setup-pstack/scripts/read-sheet.sh"
    context="${PLUGIN_ROOT}/hooks/session-start-context.md"
    ;;
  *)
    echo "session-start.sh: unknown runtime '${1:-}' (expected claude, codex, antigravity, devin, or opencode)" >&2
    exit 2
    ;;
esac

# The routing text names Orca's orchestration, so it speaks only where an agent
# can reach it. T3 Code runs the same agent CLIs from the same homes, and
# t3-pstack routes those sessions, so a T3 marker silences this hook even
# inside an Orca pane. The markers are the exact variables T3 sets on each
# agent process (docs/COEXISTENCE.md 1.1), never a T3CODE_ prefix: Orca itself
# exports T3CODE_TELEMETRY_ENABLED.
in_t3() {
  [ -n "${T3CODE_THREAD_ID:-}" ] && return 0
  [ -n "${T3_ACP_MCP_ENDPOINT:-}" ] && return 0
  [ "${CLAUDE_CODE_ENTRYPOINT:-}" = t3-code ] && return 0
  [ "${CODEX_INTERNAL_ORIGINATOR_OVERRIDE:-}" = "T3 Code" ] && return 0
  # A Windows path, as Git Bash passes it, separates with backslashes.
  case "$(printf '%s' "${GEMINI_HOME:-}" | tr "\\\\" /)" in
    */userdata/providers/antigravity/*) return 0 ;;
  esac
  return 1
}
# A chat Orca starts carries ORCA_AGENT_SESSION_ID; a terminal pane Orca opens
# carries ORCA_PANE_KEY.
in_orca() {
  [ -n "${ORCA_AGENT_SESSION_ID:-}" ] || [ -n "${ORCA_PANE_KEY:-}" ]
}

speak=true
if in_t3 || ! in_orca; then
  speak=false
fi

# One sheet per machine. A sheet that cannot be decoded counts as missing, so
# the hook stays on.
sheet="${XDG_CONFIG_HOME:-$HOME/.config}/orca-pstack/models.md"
if $speak; then
  if ! { [ -f "$sheet" ] && [ -r "$sheet" ] && normalized=$(sh "$reader" "$sheet"); }; then
    normalized=
  fi
  if printf '%s\n' "$normalized" | grep -qx 'session hook: off'; then
    speak=false
  fi
fi

# The sheet's role lines follow the context, with its defaults and budget, so
# a chat has each role's agent and model before it starts its first worker.
# A line shows only when orca-sheet.mjs reads it as a pstack role's entries,
# so no other text in the sheet reaches the chat's context: not a retired
# role, a line the checker refuses, other comments, or the `session hook:`
# line. session-start.ps1 has the same patterns. A sheet with no role line
# adds nothing.
sheet_lines() {
  printf '%s\n' "$normalized" | sheet=$sheet LC_ALL=C awk '
    BEGIN {
      id = "[A-Za-z0-9][A-Za-z0-9._@:-]*"
      entry = "(inherit-parent|auto|[a-z0-9][a-z0-9-]*/" id "(/" id ")*(\\[1m\\])?([ \t]+effort=(minimal|low|medium|high|xhigh))?)"
      role = "^(feature, refactoring|bug-fix|perf-issue|hillclimb|judgment and prose|arena runners|arena cross-judge pool|swarm workers|interrogate reviewers): " entry "([ \t]*,[ \t]*" entry ")*$"
      # Antigravity takes the level in the model ID, never as effort=.
      agy_effort = "(: |,)[ \t]*antigravity/[^,]*[ \t]effort="
    }
    /^# defaults: [0-9]+$/ || /^# budget: (large [(]xhigh[)]|medium [(]high[)]|small [(]medium[)])$/ { lines = lines $0 "\n" }
    $0 ~ role && $0 !~ agy_effort { lines = lines $0 "\n"; roles++ }
    END { if (roles) printf "\nModel sheet (%s):\n%s", ENVIRON["sheet"], lines }'
}

if [ -n "$reply_head" ]; then
  if $speak; then
    # One JSON string, escaped as JSON.stringify escapes it: a quote, a
    # backslash, and each control character. The escapes are string constants,
    # never a gsub replacement, whose backslashes busybox awk and gawk --posix
    # read differently from gawk and mawk.
    sheet_lines | LC_ALL=C awk -v head="$reply_head" -v tail="$reply_tail" '
      BEGIN {
        for (i = 1; i < 32; i++) esc[sprintf("%c", i)] = sprintf("\\u%04x", i)
        esc[sprintf("%c", 8)] = "\\b"; esc["\t"] = "\\t"; esc["\n"] = "\\n"; esc[sprintf("%c", 12)] = "\\f"; esc["\r"] = "\\r"
        esc["\""] = "\\\""; esc["\\"] = "\\\\"
        printf "%s\"", head
      }
      {
        line = $0 "\n"
        out = ""
        for (i = 1; i <= length(line); i++) {
          c = substr(line, i, 1)
          out = out ((c in esc) ? esc[c] : c)
        }
        printf "%s", out
      }
      END { print "\"" tail }' "$context" -
  else
    echo '{}'
  fi
elif $speak; then
  # OpenCode skills have no namespace, and OpenCode refuses
  # `orca-pstack:poteto-mode`, so its text names each skill bare.
  if [ "$1" = opencode ]; then
    sed 's/orca-pstack://g' "$context"
  else
    cat "$context"
  fi
  sheet_lines
fi
