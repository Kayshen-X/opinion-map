"""Start the local app. No remote clients or logging of prompts."""

import ipaddress
import json
import os
import socket
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

os.chdir(Path(__file__).resolve().parent)


def check_synthetic():
    try:
        public = ["mp.weixin.qq.com", "www.paulgraham.com", "api.fxtwitter.com"]
        vals = [socket.gethostbyname(h) for h in public]
        return len(set(vals)) == len(vals) and all(
            ipaddress.ip_address(x) in ipaddress.ip_network("198.18.0.0/15") for x in vals
        )
    except Exception:
        return False


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("MAP_PORT", 47831))
    origin = f"http://127.0.0.1:{port}"
    if not (1024 <= port <= 65535):
        sys.exit("请使用 1024 至 65535 之间的端口")

    def up():
        try:
            with urllib.request.urlopen(origin + "/api/health", timeout=1) as f:
                return json.load(f)["app"] == "opinion-map"
        except Exception:
            return False

    if up():
        if "--no-open" not in sys.argv:
            webbrowser.open(origin + "/")
        print("已运行 " + origin)
        sys.exit(0)
    if "MAP_FAKE_DNS" not in os.environ and check_synthetic():
        os.environ["MAP_FAKE_DNS"] = "1"
    if "--no-open" not in sys.argv:

        def launch():
            for i in range(60):
                if up():
                    webbrowser.open(origin + "/")
                    return
                time.sleep(0.35)

        threading.Thread(target=launch, daemon=True).start()
    print("观点地图 " + origin + "  关闭本终端或按 Ctrl+C 停止服务。", flush=True)
    uvicorn.run(
        "server.app:app",
        host="127.0.0.1",
        port=port,
        access_log=False,
        log_level="warning",
        proxy_headers=False,
    )
