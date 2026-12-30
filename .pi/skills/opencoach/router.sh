#!/bin/bash

# OpenCoach Skill Router
# Dispatches commands to the appropriate scripts (TS or Bash)

# --athlete <slug> selects the athlete every command acts on (OPENCOACH_ATHLETE)
ARGS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --athlete)
      [ $# -ge 2 ] || { echo "Error: --athlete requires a slug" >&2; exit 1; }
      export OPENCOACH_ATHLETE="$2"
      shift 2
      ;;
    --athlete=*) export OPENCOACH_ATHLETE="${1#*=}"; shift ;;
    *) ARGS+=("$1"); shift ;;
  esac
done
set -- "${ARGS[@]}"
COMMAND=$1
shift # Shift arguments to pass the rest to the scripts

SKILL_DIR=$(dirname "$0")
SCRIPTS_DIR="$SKILL_DIR/scripts"

command -v bun >/dev/null || { echo "bun is required — install from https://bun.sh" >&2; exit 1; }

case $COMMAND in
  save-session)
    # Usage: opencoach save-session <type> --date YYYY-MM-DD
    #        opencoach save-session <type> <file_path>
    #        opencoach save-session all --date YYYY-MM-DD
    bun run "$SCRIPTS_DIR/coach-save-session.ts" "$@"
    ;;
  new-session)
    # Usage: opencoach new-session <type> --date YYYY-MM-DD [--force]
    bun run "$SCRIPTS_DIR/coach-new-session.ts" "$@"
    ;;
  commit-session)
    # Usage: opencoach commit-session --date YYYY-MM-DD [--dry-run] [--include-extra]
    bun run "$SCRIPTS_DIR/coach-commit-session.ts" "$@"
    ;;
  update-profile-from-appointment)
    # Usage: opencoach update-profile-from-appointment --date YYYY-MM-DD [--apply]
    bun run "$SCRIPTS_DIR/coach-update-profile.ts" "$@"
    ;;
  analyze-progress)
    # Usage: opencoach analyze-progress
    bun run "$SCRIPTS_DIR/coach-analyze-progress.ts" "$@"
    ;;
  import-pdf)
    # Usage: opencoach import-pdf <pdf_file_path>
    bun run "$SCRIPTS_DIR/coach-import-pdf.ts" "$@"
    ;;
  setup-profile)
    # Usage: opencoach setup-profile
    bun run "$SCRIPTS_DIR/coach-setup-profile.ts" "$@"
    ;;
  setup-notes)
    # Usage: opencoach setup-notes
    bun run "$SCRIPTS_DIR/coach-setup-athlete-notes.ts" "$@"
    ;;
  checkin)
    # Usage: opencoach checkin
    bun run "$SCRIPTS_DIR/coach-checkin.ts" "$@"
    ;;
  wger-push)
    # Usage: opencoach wger-push [--date YYYY-MM-DD] [--apply] [--refresh]
    bun run "$SCRIPTS_DIR/coach-wger-push.ts" "$@"
    ;;
  wger-push-diet)
    # Usage: opencoach wger-push-diet [--date YYYY-MM-DD] [--apply]
    bun run "$SCRIPTS_DIR/coach-wger-push-diet.ts" "$@"
    ;;
  wger-pull)
    # Usage: opencoach wger-pull [--routine <id>] [--date YYYY-MM-DD] [--out <path>]
    bun run "$SCRIPTS_DIR/coach-wger-pull.ts" "$@"
    ;;
  wger-pull-diet)
    # Usage: opencoach wger-pull-diet [--date YYYY-MM-DD] [--out <path>]
    bun run "$SCRIPTS_DIR/coach-wger-pull-diet.ts" "$@"
    ;;
  wger-pull-measures)
    # Usage: opencoach wger-pull-measures [--date YYYY-MM-DD] [--history] [--out <path>]
    bun run "$SCRIPTS_DIR/coach-wger-pull-measures.ts" "$@"
    ;;
  wger-pull-exercises)
    # Usage: opencoach wger-pull-exercises [--out <path>]
    bun run "$SCRIPTS_DIR/coach-wger-pull-exercises.ts" "$@"
    ;;
  find-exercises)
    # Usage: opencoach find-exercises [--query TEXT] [--equipment CSV] [--category TEXT] [--muscle TEXT] [--limit N]
    bun run "$SCRIPTS_DIR/coach-find-exercises.ts" "$@"
    ;;
  wger-patch)
    # Usage: opencoach wger-patch <add|rm|set> --day <name> --id <wger_id|name> [--apply]
    bun run "$SCRIPTS_DIR/coach-wger-patch.ts" "$@"
    ;;
  wger-diff)
    # Usage: opencoach wger-diff [--date YYYY-MM-DD] [--routine <id>]
    bun run "$SCRIPTS_DIR/coach-wger-diff.ts" "$@"
    ;;
  diet-check)
    # Usage: opencoach diet-check [--date YYYY-MM-DD] [--draft <path>]
    bun run "$SCRIPTS_DIR/coach-diet-check.ts" "$@"
    ;;
  floors)
    # Usage: opencoach floors
    bun run "$SCRIPTS_DIR/coach-floors.ts" "$@"
    ;;
  wger-account)
    # Usage: opencoach wger-account <username> [--name "First Last"] [--no-token]
    bun run "$SCRIPTS_DIR/coach-wger-account.ts" "$@"
    ;;
  --help|-h|help)
    echo ""
    echo "Usage: opencoach <command> [options]"
    echo ""
    echo "Data commands:"
    echo "  save-session <type> --date YYYY-MM-DD       Validate a draft (diet/training) or appointment"
    echo "  save-session all --date YYYY-MM-DD          Validate diet draft + training draft + appointment"
    echo "  new-session <type> --date YYYY-MM-DD        Generate a schema-valid draft (diet/training/appointment)"
    echo "  commit-session --date YYYY-MM-DD            Stage appointment + profile + analytics for date"
    echo "  update-profile-from-appointment --date ...  Preview/apply preference changes to profile.json"
    echo ""
    echo "  Types for save-session / new-session:"
    echo "    diet | training | appointment | all"
    echo ""
    echo "wger delivery:"
    echo "  wger-push --date YYYY-MM-DD [--apply]       Push training draft to wger (dry run by default)"
    echo "  wger-push-diet --date YYYY-MM-DD [--apply]  Push diet draft to wger (dry run by default)"
    echo "  wger-pull [--routine <id>]                  Pull a wger routine into a training draft"
    echo "  wger-pull-diet                              Pull wger nutrition plans into a diet draft"
    echo "  wger-pull-measures [--date] [--history]     Pull a wger check-in into a measures JSON"
    echo "  wger-pull-exercises                         Refresh the cached wger exercise index"
    echo "  find-exercises [--query] [--equipment]      Search cached wger exercises without dumping all rows"
    echo "  wger-patch <add|rm|set> --day <name> --id ...  Edit a routine in place (dry run; --apply writes)"
    echo "  wger-diff [--date]                          Diff the local training draft against wger"
    echo "  diet-check [--date]                         Sum diet draft macros vs targets + Michaels floors"
    echo "  floors                                      Print Michaels floors from the latest measurement"
    echo "  wger-account <username> [--name ...]        Create wger athlete account + set active token"
    echo ""
    echo "Analysis commands:"
    echo "  analyze-progress                            WROC from wger measurements + recommendations"
    echo "  checkin                                     Weekly check-in → wger measurements"
    echo ""
    echo "Setup commands:"
    echo "  setup-profile                               Initialize or update profile.json"
    echo "  import-pdf <path>                           Import data from a PDF document"
    echo ""
    echo "Options:"
    echo "  --help    Show help for any command (e.g. opencoach save-session --help)"
    echo ""
    echo "Examples:"
    echo "  opencoach new-session diet --date 2026-04-05"
    echo "  opencoach save-session diet --date 2026-04-05"
    echo "  opencoach save-session all --date 2026-04-05"
    echo "  opencoach commit-session --date 2026-04-05 --dry-run"
    echo "  opencoach update-profile-from-appointment --date 2026-04-05 --apply"
    echo ""
    ;;
  *)
    echo "Error: unknown command '${COMMAND}'"
    echo ""
    echo "Run  opencoach --help  to see available commands."
    exit 1
    ;;
esac
