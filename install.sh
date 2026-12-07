#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
config=${OPENCODE_CONFIG_DIR:-}
if [[ -z "$config" ]] && command -v opencode >/dev/null; then
    config=$(opencode debug paths 2>/dev/null | sed -n 's/^config[[:space:]][[:space:]]*//p') || config=
fi
config=${config:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode}

uninstall=0
for arg in "$@"; do
    case "$arg" in
        --all) ;;
        --uninstall) uninstall=1;;
        -h|--help) echo 'Usage: ./install.sh [--all | --uninstall]'; exit 0;;
        *) echo "Unknown option: $arg" >&2; exit 2;;
    esac
done

paths=(plugins/session-comm skills/session-comm)
for entry in "${paths[@]}"; do
    target="$repo/$entry"
    link="$config/$entry"
    if [[ -L "$link" && $(readlink "$link") == "$target" ]]; then
        if [[ $uninstall -eq 1 ]]; then rm "$link"; fi
    elif [[ $uninstall -eq 0 && ( -e "$link" || -L "$link" ) ]]; then
        echo "Refusing to replace $link" >&2
        exit 1
    fi
done
[[ $uninstall -eq 0 ]] || exit 0

for entry in "${paths[@]}"; do
    target="$repo/$entry"
    link="$config/$entry"
    mkdir -p "${link%/*}"
    if [[ ! -L "$link" || $(readlink "$link") != "$target" ]]; then ln -s "$target" "$link"; fi
    printf 'Installed %s -> %s\n' "$link" "$target"
done
