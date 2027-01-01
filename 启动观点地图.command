#!/bin/zsh
set -eu
cd "$(dirname "$0")"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ "$(uname -s)" != Darwin || "$(uname -m)" != arm64 ]]; then
  echo "本机模型需要 Apple Silicon Mac。网页版可在任意系统的现代浏览器中使用。"
  exit 1
fi
if [[ ! -x .venv/bin/python ]] || ! .venv/bin/python -B -c 'import fastapi,uvicorn,mlx_lm,bs4' >/dev/null 2>&1; then
  echo "准备安装本机模型和阅读服务的依赖。Python 环境只放在当前目录。"
  if command -v uv >/dev/null; then
    if [[ ! -x .venv/bin/python ]]; then uv venv --python 3.13 .venv; fi
    uv pip install --python .venv/bin/python -r requirements-mac.lock
  elif command -v python3.13 >/dev/null; then
    python3.13 -m venv .venv
    .venv/bin/python -m pip install -r requirements-mac.lock
  else
    echo "首次启动请先安装 uv 或 Python 3.13，再打开此文件。"
    exit 1
  fi
fi
if ! .venv/bin/python -B -c 'from server.inference import ready; raise SystemExit(not ready())'; then
  read -r 'reply?是否下载约 2.3 GB 的 Qwen3 4B 本机模型？ [y/N] '
  case "$reply" in
    y|Y|yes|YES) .venv/bin/python -B tools/model.py ;;
    *) echo "跳过模型下载，可用原句速读或自行设置 API Key。" ;;
  esac
fi
exec .venv/bin/python -B start.py "$@"
