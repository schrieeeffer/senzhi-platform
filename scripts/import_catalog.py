"""Import UTF-8 catalog JSONL or a catalog.zip from a file or HTTPS URL."""
import argparse
import getpass
import http.cookiejar
import io
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPCookieProcessor, Request, build_opener, urlopen
from zipfile import ZipFile, is_zipfile
from contextlib import ExitStack


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", help="JSONL/ZIP path or https:// URL")
    parser.add_argument("--server", default="http://127.0.0.1:18690")
    parser.add_argument("--login", default="admin")
    parser.add_argument("--check", action="store_true", help="validate the input without logging in")
    args = parser.parse_args()
    server = urlsplit(args.server)
    if server.scheme != "https" and not (server.scheme == "http" and server.hostname in ("localhost", "127.0.0.1", "::1")):
        parser.error("--server requires HTTPS or HTTP loopback")
    opener = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def post(path, data):
        req = Request(args.server.rstrip("/") + "/api/" + path,
                      data=json.dumps(data).encode(), headers={"Content-Type": "application/json", "X-Senzhi": "1"})
        try:
            with opener.open(req, timeout=45) as response:
                return json.load(response)
        except HTTPError as error:
            raise ValueError(f"HTTP {error.code}: {error.read(500).decode('utf-8', 'replace')}") from None

    with ExitStack() as stack:
        if args.source.startswith("https://"):
            raw = stack.enter_context(tempfile.TemporaryFile())
            with urlopen(args.source, timeout=45) as remote:
                if urlsplit(remote.geturl()).scheme != "https":
                    raise ValueError("download redirected outside HTTPS")
                shutil.copyfileobj(remote, raw)
            raw.seek(0)
        else:
            raw = stack.enter_context(Path(args.source).open("rb"))
        if is_zipfile(raw):
            archive = stack.enter_context(ZipFile(raw))
            raw = stack.enter_context(archive.open("catalog.jsonl"))
        else:
            raw.seek(0)
        lines = stack.enter_context(io.TextIOWrapper(raw, encoding="utf-8-sig"))
        if not args.check:
            password = os.getenv("SENZHI_IMPORT_PASSWORD") or getpass.getpass("Password: ")
            # 把命令行指定的账号和密码交 AuthController.login，保存服务器返回的会话 Cookie 供后续逐行导入。
            post("auth/login", {"login": args.login, "password": password})
        created = updated = checked = 0
        for number, line in enumerate(lines, 1):
            if not line.strip():
                continue
            try:
                row = json.loads(line)
                required = ["category", "rank", "latin", "title", "source"]
                if not isinstance(row, dict):
                    raise ValueError("expected a JSON object")
                if row.get("rank") != "界":
                    required.extend(["parentRank", "parentLatin"])
                if any(not isinstance(row.get(k), str) or not row[k].strip() for k in required):
                    raise ValueError("required fields: " + ", ".join(required))
                if row["rank"] not in ("界", "门", "纲", "目", "科", "属", "种") or row["category"] not in ("动物", "植物"):
                    raise ValueError("unknown rank or category")
                checked += 1
                if not args.check:
                    # 一行目录数据交 CatalogExchange.importRow，以学名和分类级别匹配本库记录。
                    # 响应的 created 决定本次计入新增或更新。
                    if post("catalog/import", row)["created"]:
                        created += 1
                    else:
                        updated += 1
            except ValueError as error:
                raise ValueError(f"line {number}: {error}") from None
        print(f"rows={checked} created={created} updated={updated}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError) as exc:
        sys.exit(str(exc))
