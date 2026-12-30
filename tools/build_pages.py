"""GitHub Pages 판을 만든다. 사용법: python tools/build_pages.py 만들폴더 [카메라목록.json]
카메라 목록에서는 이름과 위치만 싣는다. 영상 주소에는 받은 사람의 인증 정보가 들어 있어 싣지 않는다."""
import json, os, shutil, sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = sys.argv[1]
shutil.copytree(os.path.join(HERE, "static"), out, dirs_exist_ok=True)
os.makedirs(os.path.join(out, "data"), exist_ok=True)
for n in ("graph", "places", "narrow", "traffic_sample"):
    shutil.copy(os.path.join(HERE, "data", n + ".json"), os.path.join(out, "data"))
shutil.copy(os.path.join(HERE, "pages", "pages.js"), out)
if len(sys.argv) > 2:
    with open(sys.argv[2], encoding="utf-8") as f:
        L = [[c[0], round(c[1], 5), round(c[2], 5)] for c in json.load(f)]
    with open(os.path.join(out, "data", "cams.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(L, f, ensure_ascii=False, separators=(",", ":"))


def swap(name, a, b):
    p = os.path.join(out, name)
    with open(p, encoding="utf-8") as f:
        s = f.read()
    if a not in s:
        sys.exit(f"{name} 에서 바꿀 곳을 찾지 못했습니다: {a}")
    with open(p, "w", encoding="utf-8", newline="\n") as f:
        f.write(s.replace(a, b))


swap("worker.js", '"/data/', '"data/')
swap("index.html", '<script src="app.js">', '<script src="pages.js"></script>\n<script src="app.js">')
swap("index.html", "<title>", '<meta name="referrer" content="no-referrer">\n<meta name="robots" content="noindex">\n<title>')
open(os.path.join(out, ".nojekyll"), "w").close()
