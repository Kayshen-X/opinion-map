"""Tests that work offline, without a local model or credentials."""

import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from server.app import app
from server.documents import ReadError, document, html_body
from server.sources import clean_url, permitted, resolve, x_target


class SafetyTests(unittest.TestCase):
    def test_hosts(self):
        for ip in (
            "127.0.0.1",
            "::1",
            "192.168.2.3",
            "::ffff:127.0.0.1",
            "169.254.2.1",
            "198.18.0.20",
            "0.0.0.0",
            "10.4.5.6",
            "fc00::1",
        ):
            self.assertFalse(permitted(ip))
        for url in (
            "https://user:secret@example.com",
            "file:///tmp/a.md",
            "http://internal.local/path",
            "https://example.org:9090/",
            "http://127.0.0.1/",
        ):
            with self.assertRaises(ReadError):
                clean_url(url)

    def test_resolution_must_be_public(self):
        with patch(
            "server.sources.socket.getaddrinfo", return_value=[(2, 1, 6, "", ("10.2.4.8", 443))]
        ):
            with self.assertRaises(ReadError):
                resolve("example.org", 443)

    def test_public_links(self):
        self.assertEqual(x_target("https://x.com/reader/status/12345"), ("12345", "reader", False))
        self.assertEqual(x_target("https://x.com/i/article/12345")[0], "12345")
        self.assertEqual(
            clean_url("https://mp.weixin.qq.com/s/abcdefg12345?share=2"),
            "https://mp.weixin.qq.com/s/abcdefg12345",
        )

    def test_wechat_text(self):
        raw = '<h1 id="activity-name">阅读日</h1><div id="js_content"><article><p>图书馆阅读日活动将于星期日下午举行，读者需要提前登记。</p><script>bad()</script></article><div class="rich_media_tool">留言</div></div>'
        title, rows, author = html_body(raw, "wechat")
        self.assertEqual(title, "阅读日")
        self.assertNotIn("留言", "".join(rows))
        self.assertNotIn("bad()", "".join(rows))
        self.assertEqual(document(rows, title)["title"], "阅读日")

    def test_guards(self):
        with TestClient(app, base_url="http://127.0.0.1:47831") as client:
            self.assertEqual(client.get("/api/health").json()["app"], "opinion-map")
            self.assertEqual(
                client.get("/api/health", headers={"Host": "other.example.org"}).status_code, 403
            )
            self.assertEqual(client.post("/api/read", json={}).status_code, 403)
            self.assertEqual(
                client.post(
                    "/api/read",
                    headers={"Origin": "https://example.com", "X-Map-Client": "map-v1"},
                    json={},
                ).status_code,
                403,
            )
            self.assertEqual(
                client.post(
                    "/api/read", headers={"X-Map-Client": "map-v1"}, json={"url": "file:///nope"}
                ).status_code,
                400,
            )
            self.assertEqual(client.get("/server/app.py").status_code, 404)
            self.assertEqual(client.get("/models/qwen3-4b/config.json").status_code, 404)


if __name__ == "__main__":
    unittest.main()
