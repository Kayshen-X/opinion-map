"""Import only public text, with bounded reads, fresh redirect checks and no browser credentials."""

from __future__ import annotations

import functools
import html
import http.client
import ipaddress
import json
import os
import re
import socket
import ssl
import time
import zlib
from urllib.parse import (
    parse_qsl,
    quote,
    unquote,
    urlencode,
    urljoin,
    urlsplit,
    urlunsplit,
)

from bs4 import BeautifulSoup

from .documents import (
    MAX_PAGE,
    ReadError,
    decode,
    document,
    from_raw,
    html_body,
    tidy,
)

WX = {"mp.weixin.qq.com", "mp.weixin.qq.com.cn"}
X = {
    "x.com",
    "twitter.com",
    "www.x.com",
    "www.twitter.com",
    "mobile.twitter.com",
    "mobile.x.com",
    "m.twitter.com",
}
PORTS = {"http": 80, "https": 443}
REDIRECT = {301, 302, 303, 307, 308}
FAKE = ipaddress.ip_network("198.18.0.0/15")
PROXY_DNS = os.getenv("MAP_FAKE_DNS", "0") == "1"
REQUEST_HEADER = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/json;q=0.95,text/plain;q=0.9,*/*;q=0.6",
    "Accept-Encoding": "gzip, identity",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.7",
    "Connection": "close",
}


class NetworkFailure(ReadError):
    pass


def clean_url(raw):
    s = html.unescape((raw or "").strip())
    if len(s) > 4096 or re.search(r"[\s\x00-\x1f\x7f\\]", s):
        raise ReadError("链接含空格或不可见字符，请粘贴完整的公开文章地址。", "url")
    if not s.lower().startswith(("https://", "http://")):
        if re.match(r"^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}(?:/|$)", s, re.I):
            s = "https://" + s
        else:
            raise ReadError("请输入一个 http 或 https 开头的公开文章链接。", "url")
    try:
        a = urlsplit(s)
        scheme = a.scheme.lower()
        host = (a.hostname or "").rstrip(".").encode("idna").decode().lower()
        if a.username is not None or a.password is not None or a.port not in (None, PORTS[scheme]):
            raise ValueError()
        if len(host) > 253 or not re.fullmatch(
            r"(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", host
        ):
            raise ValueError()
        if host.endswith(
            (
                ".local",
                ".localhost",
                ".lan",
                ".internal",
                ".home",
                ".home.arpa",
                ".localdomain",
                ".invalid",
                ".test",
                ".onion",
                ".intranet",
                ".arpa",
                ".localnet",
            )
        ):
            raise ValueError()
        if host in X | WX or PROXY_DNS:
            scheme = "https"
        path = quote(a.path or "/", safe="/%:@!$&'()*+,;=-._~")
        query = quote(a.query, safe="/?%:@!$&'()*+,;=-._~[]")
        if host in WX:
            if not (path.startswith("/s/") or path in ("/s", "/mp/appmsg/show", "/mp/appmsg/show/")):
                raise ReadError(
                    "微信返回了验证或非文章页面。请在微信中打开后复制正文，或导入已保存的网页。",
                    "blocked",
                )
            if path.startswith("/s/") and len(path) > 10:
                query = ""
            else:
                query = urlencode(
                    [
                        (k, v)
                        for k, v in parse_qsl(query)
                        if k in ("__biz", "mid", "idx", "sn", "chksm", "appmsgid", "itemidx")
                    ]
                )
        return urlunsplit((scheme, host, path, query, ""))
    except (ValueError, UnicodeError, KeyError) as e:
        if isinstance(e, ReadError):
            raise
        raise ReadError(
            "仅支持公开网站的标准 HTTP(S) 链接，不支持本机、私网、账号密码或其他端口。", "url"
        ) from e


def permitted(s):
    ip = ipaddress.ip_address(s)
    if ip.version == 6 and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    if ip.version == 6 and (ip.sixtofour or ip.teredo or ip in ipaddress.ip_network("64:ff9b::/96")):
        return False
    return ip.is_global and not ip.is_multicast and not ip.is_reserved and not ip.is_unspecified


def resolve(host, port, https=True):
    rows = socket.getaddrinfo(host, port, 0, socket.SOCK_STREAM)
    addresses = list(dict.fromkeys(row[-1][0] for row in rows))
    if not addresses:
        raise NetworkFailure("域名暂时没有可用地址，请检查链接。", "network")
    # Explicit compatibility for system-wide TUN synthetic DNS. Literal IPs and local names are never accepted.
    proxy = (
        PROXY_DNS and https and port == 443 and all(ipaddress.ip_address(v) in FAKE for v in addresses)
    )
    if not proxy and not all(permitted(ip) for ip in addresses):
        raise ReadError("已停止访问非公开地址。请直接粘贴文章正文。", "url")
    return sorted(addresses, key=lambda s: ":" in s)


@functools.lru_cache(maxsize=1)
def tls_context():
    return ssl.create_default_context()


def get_once(url, deadline):
    u = urlsplit(url)
    host = u.hostname
    https = u.scheme == "https"
    port = PORTS[u.scheme]
    if not https and PROXY_DNS:
        raise ReadError("当前网络仅支持 HTTPS。", "network")
    addresses = resolve(host, port, https)
    last = None
    targets = addresses[:2] if len(addresses) > 1 else addresses * 2
    for target in targets:
        conn = None
        sock = None
        try:
            left = deadline - time.monotonic()
            if left < 0.1:
                raise TimeoutError()
            timeout = min(11, left)
            sock = socket.create_connection((target, port), timeout)
            if https:
                sock = tls_context().wrap_socket(sock, server_hostname=host)
            conn = http.client.HTTPConnection(host, port, timeout=timeout)
            conn.sock = sock
            conn.request(
                "GET", urlunsplit(("", "", u.path or "/", u.query, "")), headers=REQUEST_HEADER
            )
            response = conn.getresponse()
            if response.status in REDIRECT:
                return response.status, response.getheader("Location", ""), None, None, None
            if response.status != 200:
                raise NetworkFailure(
                    "此页面需要登录、限制访问或暂时不可用，请切换到粘贴正文。"
                    if response.status in (401, 403, 404, 429, 451)
                    else "源网站暂时未能返回正文，稍后可重试。",
                    "blocked" if response.status < 500 else "network",
                )
            mime = response.headers.get_content_type().lower()
            charset = response.headers.get_content_charset()
            if mime not in (
                "text/html",
                "application/xhtml+xml",
                "text/plain",
                "text/markdown",
                "application/json",
                "application/pdf",
                "application/octet-stream",
                "text/x-markdown",
                "application/x-markdown",
            ):
                raise ReadError("链接指向的不是可读取的文章或 PDF。", "unsupported")
            size = int(response.getheader("Content-Length") or 0)
            if size > MAX_PAGE:
                raise ReadError("目标页面超过 12 MB，请提取正文后粘贴。", "large")
            enc = (response.getheader("Content-Encoding") or "identity").lower().strip()
            dec = zlib.decompressobj(16 + zlib.MAX_WBITS) if enc in ("gzip", "x-gzip") else None
            if enc not in ("gzip", "x-gzip", "identity"):
                raise ReadError("网页压缩格式暂不支持，请导入文本。")
            out = bytearray()
            incoming = 0
            while not response.isclosed():
                left = deadline - time.monotonic()
                if left <= 0:
                    raise TimeoutError()
                if sock.fileno() >= 0:
                    sock.settimeout(min(10, left))
                chunk = response.read1(65536)
                if not chunk:
                    break
                incoming += len(chunk)
                out.extend(dec.decompress(chunk, MAX_PAGE + 1 - len(out)) if dec else chunk)
                if len(out) > MAX_PAGE or incoming > MAX_PAGE:
                    raise ReadError("页面太大，请导入所需章节。", "large")
            if response.length not in (0, None) or (dec and not dec.eof):
                raise OSError("truncated article response")
            return response.status, None, bytes(out), mime, charset
        except (ReadError, ssl.SSLCertVerificationError):
            raise
        except (OSError, ValueError, http.client.HTTPException, zlib.error) as e:
            last = e
        finally:
            if conn:
                conn.close()
            if sock:
                sock.close()
    raise NetworkFailure("网站连接失败。可以重试，或打开原文后直接粘贴。", "network") from last


def fetch(url, timeout=26, allow_x=False):
    deadline = time.monotonic() + timeout
    seen = set()
    for _ in range(6):
        url = clean_url(url)
        if url in seen:
            raise ReadError("链接跳转形成了循环，请直接复制原文。", "blocked")
        seen.add(url)
        if urlsplit(url).hostname in X and not allow_x:
            return url, None, "x", None
        try:
            st, to, data, mime, charset = get_once(url, deadline)
        except (ssl.SSLError, OSError, http.client.HTTPException, ValueError) as e:
            if isinstance(e, ReadError):
                raise
            raise NetworkFailure("这个公开链接暂时无法连接，请重试或粘贴正文。", "network") from e
        if st not in REDIRECT:
            return url, data, mime, charset
        if not to:
            break
        if url.startswith("https://") and to.lower().startswith("http://"):
            raise ReadError("链接要求降级到明文连接，请改用粘贴正文。", "blocked")
        url = urljoin(url, to)
    raise ReadError("网页跳转过多，请使用文章最终地址。", "blocked")


def x_target(url):
    p = urlsplit(url)
    m = re.fullmatch(
        r"/(?:([a-zA-Z0-9_]{1,15})/(status|statuses|article)|i/web/status|i/status|i/article)/(\d{1,22})(?:/(?:photo|video)/\d+)?/?",
        p.path,
    )
    if not m:
        raise ReadError("请使用具体的公开 X 帖子或长文地址，而非主页、时间线或私信。", "url")
    handle = m[1] or "i"
    return m[3], handle, "/article/" in p.path


def _fx(number, handle, want_article):
    u, data, _, _ = fetch("https://api.fxtwitter.com/2/status/" + number, timeout=18)
    e = json.loads(data)
    s = e.get("status") or e.get("tweet") or {}
    if not isinstance(s, dict) or str(s.get("id", "")) != number:
        raise ReadError("公开帖子 ID 未匹配。", "preview")
    user = s.get("author") or {}
    owner = user.get("screen_name") or user.get("handle") or handle
    if not re.fullmatch("[a-zA-Z0-9_]{1,15}", owner):
        owner = "i"
    url = f"https://x.com/{owner}/status/{number}"
    name = tidy(user.get("name") or owner)
    art = s.get("article") or {}
    if art:
        segments = (art.get("content") or {}).get("blocks") or []
        text = [
            b.get("text")
            for b in segments
            if isinstance(b, dict) and b.get("text") and b.get("type") not in ("atomic", "code-block")
        ]
        if sum(len(x.strip()) for x in text) < 35:
            raise ReadError("目前只能读取 X 长文摘要，请在原文页面复制全文。", "preview")
        return document(
            text,
            art.get("title"),
            "X 长文",
            url,
            name,
            ["由 FxEmbed 读取公开长文，图片与视频未纳入。"],
        )
    body = tidy(s.get("text"))
    if (
        want_article
        or not body
        or re.search(r"(?:x|twitter)\.com/(?:i|\w+)/article/\d+", body)
        or (body.endswith("…") and len(body) > 170)
    ):
        raise ReadError("X 仅返回了片段。请用分享帖链接或复制完整正文。", "preview")
    return document(s["text"], "", "X 帖子", url, name, ["由 FxEmbed 读取公开帖子。"])


def _embed(number, handle):
    u, data, _, _ = fetch(
        "https://publish.twitter.com/oembed?omit_script=true&dnt=true&url="
        + quote("https://twitter.com/" + handle + "/status/" + number, safe=""),
        timeout=14,
    )
    card = json.loads(data)
    soup = BeautifulSoup(card.get("html", ""), "lxml")
    p = soup.find("p")
    if not p:
        raise ReadError("X 没有给出可读正文。", "preview")
    for br in p.find_all("br"):
        br.replace_with("\n")
    txt = p.get_text()
    if (
        re.search(r"(?:…|\.\.\.)\s*(?:https?://\S+)?$", txt.strip())
        or re.search(r"(?:x|twitter)\.com/\S*article/", txt)
        or re.search(r"https://t.co/\w+\s*$", txt)
    ):
        raise ReadError("X 公开预览可能不完整，请粘贴全文。", "preview")
    return document(
        txt,
        "",
        "X 帖子",
        f"https://x.com/{handle}/status/{number}",
        card.get("author_name", ""),
        ["来自 X 公开嵌入预览，若原帖更长请改用粘贴全文。"],
    )


def x_document(url, fx):
    number, user, is_article = x_target(url)
    if fx:
        try:
            return _fx(number, user, is_article)
        except (ValueError, TypeError, KeyError, AttributeError, OSError):
            pass
    if not is_article:
        try:
            return _embed(number, user)
        except (ValueError, TypeError, KeyError, AttributeError, OSError):
            pass
    raise ReadError(
        "无法取得 X 正文。请使用公开分享帖链接（含 /status/），或在浏览器中打开文章后粘贴全文。不会用标题代替文章。",
        "preview",
    )


def url_document(raw, fx=True):
    url, data, mime, charset = fetch(clean_url(raw))
    p = urlsplit(url)
    if mime == "x":
        return x_document(url, fx)
    if mime == "application/pdf" or data.startswith(b"%PDF-"):
        from .documents import file_document

        d = file_document(data, unquote(p.path.split("/")[-1] or "article.pdf") + ".pdf")
        d["url"] = url
        return d
    if mime == "application/octet-stream" and b"\0" in data[:4000]:
        raise ReadError("这是一个二进制文件，请改用文档上传。")
    text = decode(data, charset)
    if mime in (
        "text/plain",
        "text/markdown",
        "text/x-markdown",
        "application/x-markdown",
    ) or p.path.lower().endswith((".md", ".txt", ".markdown")):
        return from_raw(text, "auto", source="网页文本", url=url)
    wx = p.hostname in WX
    comments = []
    t, lines, w = html_body(text, "wechat" if wx else "html", comments=comments)
    return {**document(lines, t, "微信公众号" if wx else p.hostname, url, w), "comments": comments}
