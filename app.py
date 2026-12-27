# -*- coding: utf-8 -*-
"""《白银之城》本机抽卡档案服务 CLI 启动入口。"""
from __future__ import annotations

import argparse
import os
import webbrowser
from contextlib import closing
from pathlib import Path

from sp_gacha import pac_capture
from sp_gacha.constants import load_external_catalog
from sp_gacha.security import ensure_plain_dir, is_plain
from sp_gacha.server import APP_ROOT, make_server
from sp_gacha.store import Store


def _resolve_db_path(raw_db: str) -> Path:
    app_root = APP_ROOT.resolve()
    path = (app_root / raw_db).resolve()
    if not path.is_relative_to(app_root) or path == app_root:
        raise ValueError("数据库必须位于程序目录内")
    ensure_plain_dir(path.parent, create=True, boundary=app_root)
    if path.exists() and not is_plain(path):
        raise ValueError("数据库路径不能为符号链接或重解析点")
    return path


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="白银之城 · 本机抽卡档案")
    parser.add_argument("--host", choices=["127.0.0.1"], default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--db", default="data/gacha.db")
    parser.add_argument("--assets", default=None, help="本地素材目录路径（默认自动探测）")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args(argv)
    try:
        db_path = _resolve_db_path(args.db)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    assets_path = Path(os.path.abspath(args.assets)) if args.assets else None
    try:
        load_external_catalog(APP_ROOT / "catalog.json")
    except Exception:
        pass
    pac_capture.cleanup_stale()
    with closing(Store(db_path)) as store, make_server(
        store, args.host, args.port, assets=assets_path
    ) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(url, flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            pac_capture.stop()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
