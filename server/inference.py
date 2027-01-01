"""Stateless local inference. All MLX calls are made on a single worker thread."""

from __future__ import annotations

import os
import re
from pathlib import Path

from .documents import ReadError

ROOT = Path(__file__).resolve().parents[1]
MODEL_DIR = Path(os.getenv("MAP_MODEL_DIR", ROOT / "models" / "qwen3-4b"))
LOCAL_NAME = "Qwen3 4B · 本机"


class Cancelled(Exception):
    pass


def check(stop):
    if stop is not None and stop.is_set():
        raise Cancelled()


def ready():
    return all(
        (MODEL_DIR / k).is_file()
        for k in ["model.safetensors", "tokenizer.json", "config.json", "chat_template.jinja"]
    )


class LocalModel:
    def __init__(self):
        self.model = None
        self.tok = None

    def load(self):
        if self.model is not None:
            return
        if not ready():
            raise ReadError("本机模型尚未安装好。请先用安装脚本完成模型准备。", "model")
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
        os.environ["TOKENIZERS_PARALLELISM"] = "false"
        try:
            from mlx_lm import load

            self.model, self.tok = load(str(MODEL_DIR), tokenizer_config={"trust_remote_code": False})
        except Exception as err:
            raise ReadError(
                "无法启动本机推理，请检查模型文件与芯片支持，或配置其他 AI 接口。", "model"
            ) from err

    def generate(self, system, user, limit, stop, on_progress):
        self.load()
        check(stop)
        import mlx.core as mx
        from mlx_lm import stream_generate
        from mlx_lm.sample_utils import make_sampler

        def scrub(s):
            return re.sub(r"<\|[^|<>\n]{1,48}\|>", " ", s)

        prompt = self.tok.apply_chat_template(
            [{"role": "system", "content": system}, {"role": "user", "content": scrub(user)}],
            tokenize=False,
            add_generation_prompt=True,
        )
        text = []
        step = 0

        def prompt_update(done, total):
            check(stop)
            if on_progress and total:
                on_progress("read", done, total)

        try:
            for block in stream_generate(
                self.model,
                self.tok,
                prompt=prompt,
                max_tokens=limit,
                sampler=make_sampler(temp=0.0),
                prefill_step_size=768,
                prompt_progress_callback=prompt_update,
            ):
                check(stop)
                text.append(block.text)
                step += 1
                if on_progress and (step == 1 or step % 32 == 0):
                    on_progress("write", step, limit)
            return "".join(text)
        finally:
            mx.clear_cache()


LOCAL = LocalModel()
