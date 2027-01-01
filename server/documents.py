from __future__ import annotations

import io
import re
import unicodedata
import zipfile
from pathlib import Path

from bs4 import BeautifulSoup
from defusedxml import ElementTree
from markdown_it import MarkdownIt

from .comments import collect_public_comments

MAX_DOC_CHARS = 80000
MAX_FILE = 14 * 1024 * 1024
MAX_PAGE = 12 * 1024 * 1024
EXTENSIONS = {".txt", ".md", ".markdown", ".mdx", ".html", ".htm", ".pdf", ".docx", ".text"}


class ReadError(ValueError):
    def __init__(self, message, kind="invalid"):
        super().__init__(message)
        self.kind = kind


def tidy(s):
    return re.sub(
        r"\s+",
        " ",
        re.sub(
            "[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b\ufeff\u2060\u202a-\u202e\u2066-\u2069]",
            "",
            unicodedata.normalize("NFC", str(s or "")),
        ),
    ).strip()


def blocks(raw):
    if isinstance(raw, str):
        raw = raw.splitlines()
    return [x for line in raw if (x := tidy(line))]


def auto_title(lines):
    if not lines:
        return "未命名文章"
    line = re.split(r"(?<=[。？！!?])\s*", lines[0], 1)[0]
    return line if len(line) < 37 else line[:35] + "…"


def paragraph_parts(p, limit):
    if len(p) <= limit:
        yield p
        return
    while len(p) > limit:
        lo = limit // 2
        cut = max([p.rfind(c, lo, limit) for c in "？。！；.!?; \t，、,"])
        cut = (cut + 1) if cut >= lo else limit
        if p[:cut].strip():
            yield p[:cut].strip()
        p = p[cut:].strip()
    if p:
        yield p


def document(
    text, title="", source="粘贴正文", url="", byline="", warnings=None, title_from_source=True
):
    lines = blocks(text)
    if not lines or len("".join(lines)) < 12:
        raise ReadError("可读正文太少。请补上原文中的观点和理由，再试一次。", "too_short")
    size = sum(len(s) for s in lines)
    if size > MAX_DOC_CHARS or len(lines) > 4200:
        raise ReadError(
            f"这篇正文约 {size:,} 字。请一次选取不超过 {MAX_DOC_CHARS:,} 字、4,200 段的章节。", "large"
        )
    title = tidy(title)
    if title and title_from_source and len(lines) > 1 and title == lines[0]:
        lines = lines[1:]
    if not title:
        title = auto_title(lines)
    pars = [p for row in lines for p in paragraph_parts(row, 1000)]
    if len("".join(pars)) < 12:
        raise ReadError("目前只读到了标题。请改用粘贴正文或导入原文文件。", "preview")
    return {
        "title": title[:140],
        "paragraphs": pars,
        "source": tidy(source)[:60],
        "url": url,
        "author": tidy(byline)[:90],
        "warnings": list(warnings or [])[:4],
        "chars": sum(map(len, pars)),
    }


def decode(raw, hint=None):
    if not raw:
        return ""
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        return raw.decode("utf-16", errors="replace")
    for enc in dict.fromkeys(["utf-8-sig", hint, "gb18030", "big5", "windows-1252"]):
        if enc and re.fullmatch(r"[\w-]{1,35}", enc):
            try:
                return raw.decode(enc)
            except (ValueError, UnicodeError, LookupError):
                pass
    return raw.decode("utf-8", errors="replace")


def visible_lines(el):
    # Insert separators around block elements, not between inline spans or links.
    for t in el.find_all(
        [
            "script",
            "noscript",
            "style",
            "template",
            "svg",
            "canvas",
            "audio",
            "video",
            "iframe",
            "object",
            "form",
            "button",
            "nav",
            "footer",
            "aside",
            "img",
            "picture",
            "source",
            "input",
        ]
    ):
        t.decompose()
    for t in list(el.find_all(True)):
        if not t.attrs:
            continue
        if (
            t.has_attr("hidden")
            or t.get("aria-hidden") == "true"
            or re.search(r"(?:display:\s*none|visibility:\s*hidden)", t.get("style", ""), re.I)
        ):
            t.decompose()
    for node in list(el.find_all(string=True)):
        if getattr(node.parent, "name", "") not in ("pre", "code"):
            node.replace_with(re.sub(r"[\r\n\t]+", " ", str(node)))
    for t in el.find_all(
        [
            "p",
            "h1",
            "h2",
            "h3",
            "h4",
            "h5",
            "h6",
            "li",
            "tr",
            "blockquote",
            "pre",
            "section",
            "figure",
            "figcaption",
            "div",
            "article",
            "dd",
            "dt",
            "hr",
        ]
    ):
        t.insert_before("\n")
        t.insert_after("\n")
    for t in el.find_all("br"):
        t.replace_with("\n")
    for t in el.find_all(["td", "th"]):
        t.insert_after("  ")
    return blocks(el.get_text())


def md_body(raw):
    raw = re.sub(r"\A\s*---[ \t]*\n(.{0,4096}?)\n---[ \t]*\n", "", raw, flags=re.S)
    out = []
    title = ""
    rules = MarkdownIt("commonmark", {"html": False, "maxNesting": 24}).enable(
        ["strikethrough", "table"]
    )
    toks = rules.parse(raw)
    cells = []
    for i, t in enumerate(toks):
        if t.type == "tr_open":
            cells = []
            continue
        if t.type == "tr_close":
            if cells:
                out.append(" ｜ ".join(cells))
            cells = []
            continue
        if t.type != "inline":
            continue
        line = "".join(
            sub.content
            if sub.type in ("text", "code_inline", "html_inline")
            else ("\n" if sub.type in ("softbreak", "hardbreak") else "")
            for sub in t.children or []
        )
        line = tidy(line)
        if not line:
            continue
        if i and toks[i - 1].type in ("th_open", "td_open"):
            cells.append(line)
        elif i and toks[i - 1].type == "heading_open" and not title and not out:
            title = line
        else:
            out.append(line)
    return title, out


def html_body(raw, kind="html", comments=None):
    s = BeautifulSoup(raw, "lxml")
    if comments is not None:
        comments.extend(collect_public_comments(s, kind == "wechat"))
        if comments:
            raw = str(s)

    def pick(sel):
        n = s.select_one(sel)
        return tidy(n.get_text(strip=True)) if n else ""

    def meta(prop):
        item = s.find("meta", attrs={"property": prop})
        return tidy(item.get("content")) if item else ""

    if kind == "wechat" or (s.select_one("#js_content") and s.select_one("#activity-name")):
        t = pick("#activity-name") or meta("og:title") or pick("title")
        author = pick("#js_name") or pick("#js_author_name")
        article = s.select_one("#js_content")
        if not article:
            raise ReadError(
                "公众号没有返回可读正文，可能需要在微信中验证或文章已下架。请复制正文、导入已保存的 HTML 或改用取文助手。",
                "blocked",
            )
        for node in article.select(
            "#js_pc_qr_code, .qr_code_pc, .rich_media_tool, .profile_card, .mp_profile_iframe, .js_wechat_follow"
        ):
            node.decompose()
        lines = visible_lines(article)
        if len("".join(lines)) < 18:
            raise ReadError("该公众号页面主要是图片、音视频或验证提示。请提供可复制的文字。", "blocked")
        return t, lines, author
    title = meta("og:title") or pick("article h1") or pick("h1") or pick("title")
    author = pick("[rel=author]") or meta("article:author")
    if kind == "x":
        article = s.select_one("[data-testid=twitterArticleReadView]") or s.select_one(
            "[data-testid=tweetText]"
        )
        if not article:
            raise ReadError(
                "保存的 X 页面中没有找到帖子正文。请粘贴原文或用取文助手读取已打开的文章。", "preview"
            )
        return (pick("[data-testid=twitter-article-title]") or title), visible_lines(article), author
    if re.search(
        r"^\s*(?:Just a moment|Access denied|安全验证|请完成验证|页面不存在|404 Not Found|请登录)",
        title,
        re.I,
    ):
        raise ReadError("页面只返回了验证或登录提示。请在正常打开文章后复制正文。", "blocked")
    article = (
        s.select_one("article")
        or s.select_one("[itemprop=articleBody]")
        or s.select_one(
            ".article-content, .post-content, .entry-content, #content_views, .RichText.ztext"
        )
    )
    if article is not None:
        for node in article.select(
            ".comments,#comments,.post-footer,.related-posts,.share-buttons,.advertisement"
        ):
            node.decompose()
        lines = visible_lines(article)
        if len("".join(lines)) > 75:
            return title, lines, author
    try:
        import trafilatura

        txt = trafilatura.extract(
            raw,
            include_comments=False,
            include_tables=True,
            include_links=False,
            include_images=False,
            no_fallback=False,
            favor_precision=True,
        )
        if txt and len(txt.strip()) >= 60:
            return title, blocks(txt), author
    except Exception:
        pass
    body = s.find("main") or s.body or s
    lines = visible_lines(body)
    if len("".join(lines)) < 40 or re.search(
        r"^(?:enable javascript|please enable cookies|请开启JavaScript|请使用微信打开)",
        " ".join(lines)[:55],
        re.I,
    ):
        raise ReadError("当前页面缺少可读取的正文。打开原链接后粘贴全文，或试试导入 HTML。", "blocked")
    return title, lines, author


def from_raw(text, fmt="auto", title="", source="粘贴正文", url=""):
    if fmt == "md" or (
        fmt == "auto"
        and re.search(
            r"(?m)^(?:#{1,5}\s|> |\s*[-*+] |\x60\x60\x60)|\[.+?\]\(https?://|\*\*[^*\n]+\*\*", text
        )
    ):
        t, lines = md_body(text)
        return document(lines, title or t, source, url)
    if fmt == "html":
        t, lines, b = html_body(text)
        return document(lines, title or t, source, url, b)
    return document(text, title, source, url, title_from_source=False)


def from_docx(data):
    ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        item = z.getinfo("word/document.xml")
        if item.file_size > 9000000:
            raise ReadError("Word 正文展开后过大，请分章导入。", "large")
        root = ElementTree.fromstring(z.read(item))
    out = []
    title = ""
    for p in root.iter(ns + "p"):
        s = tidy("".join(x.text or "" for x in p.iter(ns + "t")))
        if not s:
            continue
        style = p.find("./" + ns + "pPr/" + ns + "pStyle")
        if (
            not out
            and not title
            and style is not None
            and style.get(ns + "val") in ("Title", "Heading1", "标题1")
        ):
            title = s
        else:
            out.append(s)
    return title, out


def file_document(raw, filename):
    ext = Path(filename).suffix.lower()
    name = tidy(Path(filename).stem)[:120]
    if ext not in EXTENSIONS:
        raise ReadError("支持 Markdown、TXT、HTML、DOCX 及含文字层的 PDF。")
    if not raw:
        raise ReadError("文件是空的，请选择其他文档。")
    if len(raw) > MAX_FILE:
        raise ReadError("文件大于 14 MB。请选择更小的文档或粘贴需要阅读的片段。", "large")
    try:
        if ext == ".docx":
            t, lines = from_docx(raw)
            return document(lines, t or name, "Word")
        if ext == ".pdf":
            from pypdf import PdfReader

            pdf = PdfReader(io.BytesIO(raw), strict=False)
            if pdf.is_encrypted:
                raise ReadError("PDF 有密码保护。请提供你有权阅读的可复制文字版本。")
            if len(pdf.pages) > 160:
                raise ReadError("PDF 超过 160 页，请选取一章再导入。")
            lines = []
            empty = []
            clen = 0
            for i, page in enumerate(pdf.pages, 1):
                text = page.extract_text() or ""
                if len(tidy(text)) < 5:
                    empty.append(i)
                    continue
                clen += len(text)
                if clen > MAX_DOC_CHARS * 1.3:
                    raise ReadError("PDF 文字较多，请拆分后导入。")
                # Merge soft line breaks from PDF while preserving paragraphs.
                for part in re.split(r"\n\s*\n|(?<=[。！？.!?])\s*\n", text):
                    lines.extend(
                        blocks([re.sub(r"(?<=[\u3400-\u9fff])\n(?=[\u3400-\u9fff])", "", part)])
                    )
            if not lines:
                raise ReadError(
                    "这份 PDF 似乎只有扫描图，没有提取到正文。请先 OCR 或粘贴文字。", "scan"
                )
            t = tidy(getattr(pdf.metadata, "title", "")) if pdf.metadata else ""
            notes = [f"有 {len(empty)} 页未提取到有效文字，分析只使用已读出的部分。"] if empty else []
            return document(lines, t or name, "PDF", warnings=notes)
        if b"\x00" in raw[:1000] and raw[:2] not in (b"\xff\xfe", b"\xfe\xff"):
            raise ReadError("该文件不是可识别的文本。")
        body = decode(raw)
        if ext in (".md", ".markdown", ".mdx"):
            t, lines = md_body(body)
            return document(lines, t or name, "Markdown")
        if ext in (".htm", ".html"):
            t, lines, a = html_body(body)
            return document(lines, t or name, "HTML", byline=a)
        return document(body, name, "TXT")
    except ReadError:
        raise
    except Exception as e:
        raise ReadError("文档未能解析，请检查格式、加密情况，或改用粘贴正文。") from e
