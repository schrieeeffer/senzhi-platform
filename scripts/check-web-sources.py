"""检查重命名页面后容易断开的模块、模板、样式和 JSP 引用。直接运行本文件即可。"""

from html.parser import HTMLParser
from pathlib import Path
import re
import sys


FRONTEND = Path(__file__).resolve().parents[1] / "frontend"
TEMPLATE = re.compile(r'<template\s+id="([\w-]+)">')
NATIVE_TEMPLATE = re.compile(r'<template\s+id="([\w-]+)"\s+data-dom-template>')
DOM_LOOKUP = re.compile(r'(?:getElementById\("([\w-]+)"\)|querySelector\("#([\w-]+)"\))')
TEMPLATE_LINK = re.compile(r'''["']([\w./-]+\.html#[\w-]+)["']''')
MODULE_LINK = re.compile(r'''(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["'](\.[^"']+\.js)["']''')
TEMPLATE_FILE = re.compile(r'''["']((?:pages|layout|components)/[\w./-]+\.html)["']''')
ENTRY_LINK = re.compile(r'''(?:src|href)=["'](\./[^"']+\.(?:js|css))["']''')
STYLE_LINK = re.compile(r'''@import\s+url\(["']([^"']+)["']\)''')
JSP_LINK = re.compile(r'''(?:src|href)="\$\{applicationScope\.uiBase\}([^"]+)"''')
FIXED_LINK = re.compile(r'''\bref\(\s*"[^"\n]+"\s*,\s*"[^"\n]+"\s*[,)]''')


class HomeControls(HTMLParser):
    """检查浏览器在运行 JS 前可以从首页 HTML 直接读到的控件。"""

    def __init__(self):
        super().__init__()
        self.in_template = False
        self.in_search = False
        self.has_query = False
        self.has_submit = False
        self.entry_routes = set()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "template":
            self.in_template = True
        if self.in_template:
            return
        if tag == "form":
            self.in_search = attrs.get("id") == "homesearch"
        if self.in_search and tag == "input" and attrs.get("name") == "q":
            self.has_query = True
        if self.in_search and tag == "button" and attrs.get("type", "submit") == "submit":
            self.has_submit = True
        if tag == "a" and "entry" in attrs.get("class", "").split():
            self.entry_routes.add(attrs.get("href"))

    def handle_endtag(self, tag):
        if tag == "template":
            self.in_template = False
        if tag == "form" and not self.in_template:
            self.in_search = False


def check_sources():
    templates = set()
    references = set()
    native_templates = {}
    dom_lookups = set()
    problems = []

    for path in sorted(FRONTEND.rglob("*")):
        relative = path.relative_to(FRONTEND)
        if relative.parts[0] == "vendor":
            continue
        if path.suffix not in {".js", ".html", ".css", ".jsp"}:
            continue
        source = path.read_text(encoding="utf-8")
        if path.suffix in {".html", ".jsp"}:
            for name in NATIVE_TEMPLATE.findall(source):
                native_templates[f"{relative.as_posix()}#{name}"] = name
        if path.suffix == ".html":
            for name in TEMPLATE.findall(source):
                key = f"{relative.as_posix()}#{name}"
                if key in templates:
                    problems.append(f"重复模板 {key}")
                templates.add(key)
        if path.suffix == ".js":
            references.update(TEMPLATE_LINK.findall(source))
            dom_lookups.update(first or second for first, second in DOM_LOOKUP.findall(source))
            if re.search(r"""createElement\(\s*["'](?:button|input|select|textarea|option|form|dialog|fieldset|a)["']""", source):
                problems.append(f"{relative.as_posix()} 应在对应 HTML 中定义交互控件")
            if FIXED_LINK.search(source):
                problems.append(f"{relative.as_posix()} 应把固定链接的文字和地址写进页面 HTML")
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
    for key, name in native_templates.items():
        if name not in dom_lookups:
            problems.append(f"原生 HTML 模板没有调用处 {key}")
    home = HomeControls()
    home.feed((FRONTEND / "index.html").read_text(encoding="utf-8"))
    if not (home.has_query and home.has_submit):
        problems.append("index.html 缺少可直接预览的图鉴搜索框或提交按钮")
    routes = {"#identify/image", "#identify/audio", "#atlas", "#chat", "#community",
              "#list/question", "#fieldmap", "#workspace"}
    for route in sorted(routes - home.entry_routes):
        problems.append(f"index.html 缺少首页业务入口 {route}")
    return templates | set(native_templates), problems


if __name__ == "__main__":
    templates, problems = check_sources()
    if problems:
        sys.exit("\n".join(problems))
    print(f"已核对 {len(templates)} 个模板和前端文件引用。")
