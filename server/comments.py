"""Read comment data already present in public markup. No cookies or script execution."""

import html
import json
import re


def collect_public_comments(soup, wx=False):
    out, seen = [], set()

    def add(by, text, author=False, depth=0):
        if not isinstance(text, str) or not isinstance(by, str) or len(out) >= 100:
            return
        pair = (" ".join(by.split())[:48], " ".join(text.split()))
        if pair in seen or not pair[1] or len(pair[1]) > 80000:
            return
        seen.add(pair)
        out.append(
            {
                "by": pair[0],
                "text": pair[1],
                "isAuthor": author,
                "depth": depth,
                "via": "公众号留言" if wx else "网页评论",
            }
        )

    def read_nodes(value, level=0, comment=False):
        if level > 9 or len(out) >= 100:
            return
        if isinstance(value, list):
            for item in value[:200]:
                read_nodes(item, level + 1, comment)
        elif isinstance(value, dict):
            if comment or str(value.get("@type", "")).endswith("Comment"):
                by = value.get("nick_name") or value.get("nickname") or value.get("author") or ""
                if isinstance(by, dict):
                    by = by.get("name", "")
                add(
                    by,
                    value.get("text") or value.get("content") or value.get("description"),
                    value.get("is_author") == 1,
                    int(bool(value.get("parentId"))),
                )
            for key in [
                "@graph",
                "mainEntity",
                "comment",
                "comments",
                "comment_list",
                "elected_comment",
                "reply_list",
                "reply",
            ]:
                if key in value:
                    read_nodes(
                        value[key],
                        level + 1,
                        key in ["comments", "comment", "comment_list", "elected_comment", "reply_list"],
                    )

    for script in soup.find_all("script"):
        text = script.string or ""
        if len(text) > 1500000:
            continue
        try:
            if script.get("type") == "application/ld+json":
                read_nodes(json.loads(text))
            elif wx and "preload_comment_list" in text:
                match = re.search(
                    r"""\bpreload_comment_list\s*=\s*['"](\[[^\n]*?\]|\{[^\n]*?\})['"]\s*;""", text
                )
                if match:
                    read_nodes(json.loads(html.unescape(match[1])), comment=True)
        except (ValueError, TypeError, RecursionError):
            continue
    selector = '.comment-item,.comment_item,.comment__item,.comments .comment,.comment-list .comment,.commentlist .comment,#comments .comment,[itemprop="comment"],[itemtype$="/Comment"],.weui-comment__item,.weui-comment,.wx_comment_item,.js_comment_item,#js_comment_list > li,.reply-item,.discuss-item,[data-comment-id]'
    for entry in soup.select(selector)[:200]:
        if entry.has_attr("hidden") or entry.get("aria-hidden") == "true":
            continue
        by = entry.select_one(
            '[itemprop="author"],.nickname,.nick_name,.comment-author,.comment_author,.comment-nickname,.weui-comment__nickname,.wx_comment_nickname,.user-name,.author,.fn'
        )
        content = entry.select_one(
            '[itemprop="text"],[itemprop="commentText"],.comment-content,.comment_content,.comment-text,.comment_text,.wx_comment_content,.weui-comment__content,.js_comment_content,.reply-content,.comment-body,.text,.content,p'
        )
        if content:
            add(by.get_text(" ", strip=True) if by else "", content.get_text(" ", strip=True))
    for el in soup.select(
        selector + ",#comments,.comments,.comment-list,.commentlist,#js_comment_list"
    ):
        if el.parent:
            el.decompose()
    return out
