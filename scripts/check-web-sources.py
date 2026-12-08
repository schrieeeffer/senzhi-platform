"""检查重命名页面后容易断开的模块、模板、样式和 JSP 引用。直接运行本文件即可。"""

from pathlib import Path
import re
import sys


FRONTEND = Path(__file__).resolve().parents[1] / "frontend"
TEMPLATE = re.compile(r'<template\s+id="([\w-]+)">')
TEMPLATE_LINK = re.compile(r'''["']([\w./-]+\.html#[\w-]+)["']''')
MODULE_LINK = re.compile(r'''(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["'](\.[^"']+\.js)["']''')
TEMPLATE_FILE = re.compile(r'''["']((?:pages|layout|components)/[\w./-]+\.html)["']''')
ENTRY_LINK = re.compile(r'''(?:src|href)=["'](\./[^"']+\.(?:js|css))["']''')
STYLE_LINK = re.compile(r'''@import\s+url\(["']([^"']+)["']\)''')
JSP_LINK = re.compile(r'''(?:src|href)="\$\{applicationScope\.uiBase\}([^"]+)"''')


def check_sources():
    templates = set()
    references = set()
    problems = []

    for path in sorted(FRONTEND.rglob("*")):
        relative = path.relative_to(FRONTEND)
        if relative.parts[0] in {"vendor", "guide"}:
            continue
        if path.suffix not in {".js", ".html", ".css", ".jsp"}:
            continue
        source = path.read_text(encoding="utf-8")
        if path.suffix == ".html":
            for name in TEMPLATE.findall(source):
                key = f"{relative.as_posix()}#{name}"
                if key in templates:
                    problems.append(f"重复模板 {key}")
                templates.add(key)
        if path.suffix == ".js":
            references.update(TEMPLATE_LINK.findall(source))
            links = MODULE_LINK.findall(source)
            for template in TEMPLATE_FILE.findall(source):
                if not (FRONTEND / template).is_file():
                    problems.append(f"{relative.as_posix()} 找不到 {template}")
        elif path.suffix == ".html":
            links = ENTRY_LINK.findall(source)
        elif path.suffix == ".css":
            links = STYLE_LINK.findall(source)
        elif path.suffix == ".jsp":
            links = JSP_LINK.findall(source)
        else:
            links = []
        base = FRONTEND if path.suffix == ".jsp" else path.parent
        for link in links:
            if not (base / link).is_file():
                problems.append(f"{relative.as_posix()} 找不到 {link}")

    problems.extend(f"找不到模板 {key}" for key in sorted(references - templates))
    problems.extend(f"模板没有调用处 {key}" for key in sorted(templates - references))
    return templates, problems


if __name__ == "__main__":
    templates, problems = check_sources()
    if problems:
        sys.exit("\n".join(problems))
    print(f"已核对 {len(templates)} 个模板和前端文件引用。")
