"""Local-only companion. This module and the MLX weights never run on GitHub Pages."""

from __future__ import annotations

import asyncio
import concurrent.futures
import json
import re
import sys
import threading

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from .documents import ReadError
from .inference import LOCAL, LOCAL_NAME, ROOT, Cancelled, ready
from .sources import url_document

app = FastAPI(openapi_url=None, docs_url=None, redoc_url=None, redirect_slashes=False)
model_pool = concurrent.futures.ThreadPoolExecutor(max_workers=1, thread_name_prefix="map-local")
active = threading.Semaphore(3)
links = asyncio.Semaphore(4)


def jsonerr(s, k="invalid", code=400):
    return JSONResponse({"error": s, "kind": k}, status_code=code)


def encoded(data):
    return (json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n").encode()


def valid_host(host):
    return bool(re.fullmatch(r"(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?", host, re.I))


@app.middleware("http")
async def guard(request: Request, route):
    host = request.headers.get("host", "").lower()
    origin = request.headers.get("origin")
    if not valid_host(host):
        return jsonerr("仅限本机访问。", "origin", 403)
    if request.method != "GET" and request.method != "HEAD":
        if origin and origin not in ("http://" + host, "https://" + host):
            return jsonerr("不接受其他页面提交的请求。", "origin", 403)
        if request.headers.get("x-map-client") != "map-v1":
            return jsonerr("无效请求。", "origin", 403)
        if request.headers.get("sec-fetch-site") not in (None, "same-origin", "none"):
            return jsonerr("请在本站使用。", "origin", 403)
    response = await route(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Frame-Options"] = "DENY"
    return response


async def payload(request: Request):
    data = bytearray()
    async for part in request.stream():
        if len(part) + len(data) > 700000:
            raise ReadError("输入过长，请分章导入。", "large")
        data.extend(part)
    try:
        obj = json.loads(data)
        if not isinstance(obj, dict):
            raise ValueError
        return obj
    except Exception as e:
        raise ReadError("请求格式不正确。") from e


@app.get("/api/health")
async def health():
    return {
        "app": "opinion-map",
        "version": 1,
        "local": ready() and sys.platform == "darwin",
        "model": LOCAL_NAME,
        "link": True,
    }


@app.post("/api/read")
async def read(request: Request):
    try:
        obj = await payload(request)
        s = obj.get("url")
        if not isinstance(s, str):
            raise ReadError("请输入文章链接。")
        async with links:
            return await asyncio.wait_for(
                run_in_threadpool(url_document, s, obj.get("fx") is True), timeout=42
            )
    except ReadError as e:
        return jsonerr(str(e), e.kind)
    except asyncio.TimeoutError:
        return jsonerr("读取网站超时，请粘贴原文。", "network", 504)
    except Exception:
        return jsonerr("这篇文章无法直接读取。请复制正文或导入文件。", "network", 422)


def work(loop, q, stop, system, user, limit):
    def emit(msg):
        if not stop.is_set():
            try:
                loop.call_soon_threadsafe(q.put_nowait, msg)
            except RuntimeError:
                stop.set()

    try:
        text = LOCAL.generate(
            system,
            user,
            limit,
            stop,
            lambda phase, n, total: emit({"phase": phase, "n": n, "total": total}),
        )
        emit({"text": text})
    except Cancelled:
        pass
    except ReadError as e:
        emit({"error": str(e)})
    except Exception:
        emit({"error": "本地模型本次运行失败，请重试或换用其他 AI 模型。"})
    finally:
        active.release()
        emit(None)


@app.post("/api/local")
async def inference(request: Request):
    if not ready():
        return jsonerr("请先安装本机模型。", "model", 503)
    try:
        body = await payload(request)
        system = body.get("system")
        user = body.get("user")
        limit = body.get("maxTokens")
        if (
            not isinstance(system, str)
            or not isinstance(user, str)
            or not isinstance(limit, int)
            or len(system) > 6000
            or len(user) > 30000
            or not (1 <= limit <= 2400)
        ):
            raise ReadError("本文分段过长，请选取较短的章节。")
    except ReadError as e:
        return jsonerr(str(e), e.kind)
    if not active.acquire(blocking=False):
        return jsonerr("本机已有阅读任务，请稍后再试。", "busy", 429)
    q = asyncio.Queue()
    stop = threading.Event()
    loop = asyncio.get_running_loop()
    fut = loop.run_in_executor(model_pool, work, loop, q, stop, system, user, limit)

    async def stream():
        try:
            yield encoded({"phase": "load"})
            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=2.5)
                    if msg is None:
                        break
                    yield encoded(msg)
                except asyncio.TimeoutError:
                    if fut.done():
                        break
                    yield b"\n"
        finally:
            stop.set()

    return StreamingResponse(stream(), media_type="application/x-ndjson")


app.mount("/", StaticFiles(directory=ROOT / "docs", html=True), name="web")
