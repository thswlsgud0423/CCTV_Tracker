"""포위망 도구 서버. 화면을 띄우고, its_key.txt 의 키로 ITS 실시간 교통을 받는다. 월 호출 한도가 있어
화면이 열려 있을 때만 10분마다 받는다 (한 번에 12회 호출).
사용법: python server.py [--no-open]              이 컴퓨터에서만 열린다 (127.0.0.1)
       python server.py --phone [주소]           이 컴퓨터의 주소로 휴대폰 접속도 받는다(HTTPS). 처음 뜨는 접속 코드가 든 링크로만 들어올 수 있다
추적 위치가 드러나지 않도록 교통 자료는 항상 지역 전체를 요청하고, 키는 화면이나 기록에 남기지 않는다."""
import gzip, hashlib, hmac, json, os, re, secrets, shutil, socket, ssl, subprocess, sys, threading, time, urllib.error, urllib.parse, urllib.request, webbrowser
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = 8765
URL = "https://openapi.its.go.kr:9443/trafficInfo"
BOX = (34.1, 125.8, 37.25, 129.65)
STATE = dict(live=False, note="교통 자료를 받는 중", time="", s=[])
ASKED = [0.0]  # 화면이 교통을 마지막으로 물어본 때
HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
SAVED = {"roster", "session", "traffic"}  # 부대 명단, 진행 중인 훈련, 그 훈련의 교통. 이 컴퓨터에만 저장한다
LOCK = threading.Lock()
PHONE = {}  # 휴대폰 접속을 켰을 때만 {host, code}
ZIPPED = {}  # 휴대폰에는 도로 자료를 줄여 보낸다


def rev():
    """진행 중인 훈련 기록의 판. 두 기기가 서로의 기록을 덮어쓰지 않게 견준다"""
    try:
        return str(os.stat(saved("session")).st_mtime_ns)
    except OSError:
        return "0"


def code():
    """접속 코드. 처음 한 번 만들고 이 컴퓨터에만 둔다. 파일을 지우면 새 코드가 생겨 예전 링크가 막힌다"""
    p = os.path.join(HERE, "data", "saved", "phone_code.txt")
    if not os.path.exists(p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="ascii") as f:
            f.write(secrets.token_urlsafe(16))
    with open(p, encoding="ascii") as f:
        return f.read().strip()


def cert(at):
    """휴대폰과의 통신을 암호화할 인증서. 이 컴퓨터에서 직접 만들어 휴대폰에 처음 한 번 경고가 뜬다. (인증서, 열쇠, 지문)"""
    c, k = (os.path.join(HERE, "data", "saved", f"phone_{at}_{x}.pem") for x in ("cert", "key"))
    if not (os.path.exists(c) and os.path.exists(k)):
        tool = next((p for p in (shutil.which("openssl"), r"C:\Program Files\Git\usr\bin\openssl.exe", r"C:\Program Files\Git\mingw64\bin\openssl.exe") if p and os.path.exists(p)), None)
        if not tool:
            sys.exit("인증서를 만들 openssl 이 없습니다. Git for Windows 를 설치하면 함께 들어 있습니다.")
        subprocess.run([tool, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", k, "-out", c, "-days", "365", "-subj", "/CN=cordon", "-addext", f"subjectAltName=IP:{at}"], check=True, capture_output=True)
    with open(c, encoding="ascii") as f:
        mark = hashlib.sha256(ssl.PEM_cert_to_DER_cert(f.read())).hexdigest().upper()
    return c, k, " ".join(mark[i:i + 4] for i in range(0, 64, 4))


PUBLIC = {"/data/graph.json", "/data/places.json", "/data/narrow.json"}


def fetch(key, box):
    s, w, n, e = box
    q = dict(apiKey=key, type="all", minX=w, maxX=e, minY=s, maxY=n, getType="json")
    with urllib.request.urlopen(URL + "?" + urllib.parse.urlencode(q), timeout=40) as r:
        raw = r.read().decode("utf-8", "replace")
    if raw.lstrip().startswith("<"):
        return [{c.tag: (c.text or "").strip() for c in i} for i in ET.fromstring(raw).iter("item")]
    return (json.loads(raw).get("body") or {}).get("items") or []


def fetch_all(key):
    """약 1도 칸으로 나눠 3개씩 받는다. 바다만 있는 칸은 비어 있을 수 있다."""
    s, w, n, e = BOX
    a, b = round(n - s), round(e - w)
    tiles = [(s + (n - s) * i / a, w + (e - w) * j / b, s + (n - s) * (i + 1) / a, w + (e - w) * (j + 1) / b) for i in range(a) for j in range(b)]

    def one(t):
        try:
            return fetch(key, t)
        except (OSError, ValueError, ET.ParseError):
            return fetch(key, t)
    with ThreadPoolExecutor(3) as pool:
        return {i.get("linkId"): i for part in pool.map(one, tiles) for i in part}.values()


def match(items, links):
    """링크 속도를 우리 지도의 도로 구간에 붙인다. 여러 링크가 걸치면 조화 평균을 쓴다."""
    slow = {}
    for i in items:
        try:
            v = float(i.get("speed") or 0)
        except ValueError:
            continue
        if v > 0:
            for k in links.get(str(i.get("linkId")), ()):
                slow.setdefault(k, []).append(1 / v)
    return [x for k, a in sorted(slow.items()) for x in (k, round(len(a) / sum(a)))]


def traffic_loop():
    with open(os.path.join(HERE, "data", "traffic_sample.json"), encoding="utf-8") as f:
        STATE.update(json.load(f), note="저장된 교통 자료 사용 중")
    with open(os.path.join(HERE, "data", "links_wide.json"), encoding="utf-8") as f:
        links = json.load(f)
    got, why = 0, ""  # 마지막으로 실시간 자료를 받은 때
    while True:
        while time.time() - ASKED[0] > 120:  # 화면이 닫혀 있으면 부르지 않는다
            time.sleep(2)
        ok, wait = False, 60
        try:
            with open(os.path.join(HERE, "its_key.txt"), encoding="utf-8-sig") as f:
                key = f.read().strip()
            items = list(fetch_all(key)) if key else []
            flat = match(items, links)
            if flat:
                STATE.update(live=True, s=flat, time=max(str(i.get("createdDate", "")) for i in items), note="실시간 교통 반영")
                ok, got = True, time.time()
            else:
                print("받은 교통 자료가 비어 있음", flush=True)
        except urllib.error.HTTPError as x:
            over = b"4001" in x.read()[:200]  # ITS 응답 번호 4001 = 월간 호출 한도 초과
            why, wait = ("ITS 월 호출 한도 초과", 3600) if over else (f"ITS 오류 {x.code}", 120)
            print(why, flush=True)
        except (OSError, ValueError, ET.ParseError) as x:  # 오류 글에는 키가 섞일 수 있어 종류만 남긴다
            print("교통 자료 오류:", type(x).__name__, flush=True)
        if not ok:  # 잠깐 끊긴 것이면 방금 받은 자료를 계속 쓰고, 20분이 넘으면 실시간이 아니라고 알린다
            fresh = got and time.time() - got < 1200
            STATE.update(live=bool(fresh), note="실시간 교통 반영 (갱신 지연)" if fresh else (why or "실시간 연결 안 됨") + ": 저장된 교통 자료 사용 중")
        print(time.strftime("%H:%M:%S"), STATE["note"], "구간", len(STATE["s"]) // 2, flush=True)
        time.sleep(600 if ok else wait)


def saved(name):
    return os.path.join(HERE, "data", "saved", name + ".json")


RECORDS = os.path.join(HERE, "훈련기록")


def keep():
    """진행 중인 훈련을 '훈련기록' 폴더에 저장한다. 같은 훈련을 다시 저장하면 앞에 저장한 것을 새것으로 바꾼다"""
    with open(saved("session"), encoding="utf-8") as f:
        me = json.load(f)["id"]
    folder = os.path.join(RECORDS, time.strftime("%Y%m%d-%H%M%S"))
    for d in os.listdir(RECORDS) if os.path.isdir(RECORDS) else []:
        try:
            with open(os.path.join(RECORDS, d, "session.json"), encoding="utf-8") as f:
                if json.load(f)["id"] == me:
                    folder = os.path.join(RECORDS, d)
        except (OSError, ValueError, KeyError, TypeError):
            continue
    os.makedirs(folder, exist_ok=True)
    for n in ("traffic", "session"):
        if os.path.exists(saved(n)):
            shutil.copyfile(saved(n), os.path.join(folder, n + ".new"))
            os.replace(os.path.join(folder, n + ".new"), os.path.join(folder, n + ".json"))


def finish():
    """훈련을 끝내고 이어하기용 임시 자료를 지운다. 저장해 둔 기록은 그대로 둔다"""
    for n in ("session", "traffic"):
        if os.path.exists(saved(n)):
            os.remove(saved(n))


def records():
    """지난 훈련 목록. 새것부터"""
    out = []
    for d in sorted(os.listdir(RECORDS) if os.path.isdir(RECORDS) else [], reverse=True):
        try:
            done = time.mktime(time.strptime(d, "%Y%m%d-%H%M%S")) * 1000
            with open(os.path.join(RECORDS, d, "session.json"), encoding="utf-8") as f:
                x = json.load(f)
            out.append(dict(id=d, found=x["found"], done=done, seen=sum(e["cmd"] == "sight" for e in x["events"]), placed=sum(e["cmd"] == "place" for e in x["events"]), reports=len(x["log"])))
        except (OSError, ValueError, KeyError, TypeError):
            continue
    return out


CAMS = dict(at=0.0, list=[])


def cctv(fresh):
    """ITS 도로 CCTV 목록. 영상 주소는 시간이 지나면 끊기므로 20분마다, 영상이 안 나오면 1분 뒤부터 다시 받는다.
    어디를 찾는지 드러나지 않게 늘 지역 전체를 요청한다 (한 번에 2회 호출)."""
    with LOCK:
        if time.time() - CAMS["at"] > (60 if fresh else 1200):
            CAMS["at"] = time.time()
            try:
                with open(os.path.join(HERE, "its_key.txt"), encoding="utf-8-sig") as f:
                    key = f.read().strip()
                out = {}
                for kind in ("ex", "its"):
                    q = dict(apiKey=key, type=kind, cctvType=4, minX=BOX[1], maxX=BOX[3], minY=BOX[0], maxY=BOX[2], getType="json")
                    with urllib.request.urlopen("https://openapi.its.go.kr:9443/cctvInfo?" + urllib.parse.urlencode(q), timeout=40) as r:
                        rows = (json.loads(r.read()).get("response") or {}).get("data") or []
                    for c in rows if isinstance(rows, list) else [rows]:
                        u = str(c.get("cctvurl", ""))
                        if u.startswith("https://"):
                            out[c.get("cctvname"), c.get("coordx"), c.get("coordy")] = [str(c.get("cctvname")), float(c["coordy"]), float(c["coordx"]), u]
                CAMS["list"] = list(out.values())
            except (OSError, ValueError, KeyError) as x:  # 오류 글에는 키가 섞일 수 있어 종류만 남긴다
                print("CCTV 목록 오류:", type(x).__name__, flush=True)
        return CAMS["list"]


def clip(i, name):
    """카메라가 남겨 둔 지난 영상(국도는 약 15분)을 되감아 볼 수 있는 목록으로 바꾼다. 목록에 있는 카메라만 연다."""
    cams = CAMS["list"]
    if not (0 <= i < len(cams)) or cams[i][0] != name:
        return None
    url = cams[i][3]
    for _ in range(3):
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "road-tool"}), timeout=12) as r:
            base, rows = r.url, r.read(2_000_000).decode("utf-8", "replace").splitlines()
        if any(x.startswith("#EXTINF") for x in rows):
            break
        url = urllib.parse.urljoin(base, next(x for x in rows if x and x[0] != "#"))
    else:
        return None
    out, total = ["#EXTM3U", "#EXT-X-VERSION:3", "#EXT-X-TARGETDURATION:20", "#EXT-X-PLAYLIST-TYPE:VOD", "#EXT-X-MEDIA-SEQUENCE:0"], 0.0
    for x in rows:
        if x.startswith("#EXTINF:"):
            total += float(x[8:].split(",")[0])
            out.append(x)
        elif x.startswith("#EXT-X-DISCONTINUITY") and "SEQUENCE" not in x:
            out.append(x)
        elif x and x[0] != "#":
            u = urllib.parse.urljoin(base, x)
            if not u.startswith("https://"):
                return None
            out.append(u)
    return total, "\n".join(out + ["#EXT-X-ENDLIST", ""])


class Tracker:
    """CCTV 자동 추적. 분석은 따로 뜬 프로그램 3개가 맡고, 후보 사진은 메모리에만 두었다가 추적을 끝내면 지운다"""
    MAX = 18

    def __init__(self):
        self.lock, self.jobs, self.out, self.gen, self.cams, self.hits, self.want, self.no, self.seen, self.fresh = threading.Lock(), [], None, 0, {}, {}, {}, 0, 0.0, 0.0
        self.busy = 0.0
        self.ai, self.eye, self.now = None, None, None  # ai: 쓸 수 있는가 (None 은 여는 중)

    def start(self):
        import multiprocessing as mp
        import watch
        import av, numpy, PIL, scipy  # noqa: F401  없으면 여기서 알린다
        self.out = mp.Queue()
        for _ in range(3):
            i = mp.Queue()
            p = mp.Process(target=watch.worker, args=(i, self.out), daemon=True)
            p.start()
            self.jobs.append((p, i))
        self.now, self.eye = mp.Value("q", self.gen), mp.Queue()
        mp.Process(target=watch.judge, args=(self.eye, self.out, self.now), daemon=True).start()
        threading.Thread(target=self.listen, daemon=True).start()
        threading.Thread(target=self.guard, daemon=True).start()

    def guard(self):  # 화면이 닫히면 2분 뒤 멈춘다
        while True:
            time.sleep(20)
            if self.cams and time.time() - self.seen > 120:
                self.set(dict(on=False))

    def listen(self):
        while True:
            m = self.out.get()
            with self.lock:
                if m["kind"] == "ai" and "ok" in m:
                    self.ai = m["ok"]
                    if not m["ok"]:
                        print("AI 없이 추적합니다:", m["why"], flush=True)
                    continue
                if m["gen"] != self.gen:
                    continue
                if m["kind"] == "cam":
                    if m["n"] in self.cams:
                        self.cams[m["n"]].update(cars=m["cars"], upto=m["upto"], todo=m["todo"], bad=m["bad"])
                elif m["kind"] == "ai":
                    h = self.hits.get(m["no"])
                    if h:  # 순서만 바꾸고 버리지 않는다
                        h.update(shots=None, car=m["car"], ai="seen" if m["seen"] else "none")
                        if self.want.get("size") and m["car"]:
                            h["score"] = h["base"] * (1 if (m["car"] == "big") == (self.want["size"] == "big") else .5)
                        elif not m["seen"]:
                            h["score"] *= .85
                else:
                    self.no += 1
                    shots = m.pop("ai")
                    m.update(car=None, ai="wait" if self.ai is not False else "off")
                    self.hits[self.no] = m
                    m["shots"] = shots if self.ai is not False else None
                    for k in sorted(self.hits, key=lambda k: self.hits[k]["score"])[: max(0, len(self.hits) - 120)]:
                        del self.hits[k]
                if m["kind"] == "ai":
                    self.busy = 0.0
                if self.ai and time.time() - self.busy > 20:  # 순위가 높은 후보부터 한 대씩 AI에 보인다
                    k = max((k for k, h in self.hits.items() if h.get("shots")), key=lambda k: (self.hits[k]["score"], -k), default=None)
                    if k is not None:
                        self.busy = time.time()
                        self.eye.put((k, self.gen, self.hits[k]["shots"]))

    def set(self, x):
        with self.lock:
            self.seen = time.time()
            self.busy = 0.0
            if not x.get("on"):
                self.gen, self.cams, self.hits, self.want = self.gen + 1, {}, {}, {}
            else:
                if not self.jobs:
                    self.start()
                want = dict(color=str(x.get("color") or ""), size=str(x.get("size") or ""))
                if not x.get("keep"):
                    self.gen, self.hits, self.cams = self.gen + 1, {}, {}
                self.want, L, cams = want, CAMS["list"], {}
                for c in x["cams"][: self.MAX]:
                    i, n = int(c["i"]), c["n"]
                    if 0 <= i < len(L) and L[i][0] == n:
                        cams[n] = {**self.cams.get(n, dict(cars=0, upto=0.0, todo=0, bad=0)), "i": i, "from": float(c["from"]), "to": float(c["to"])}
                self.cams = cams
                if x.get("moved"):  # 새 포착 뒤에는 그 전 시각이나 다른 방향의 후보를 버린다. 볼 카메라만 바뀐 때는 찾은 후보를 남긴다
                    self.hits = {k: h for k, h in self.hits.items() if h["n"] in cams and h["t"] > cams[h["n"]]["from"] - 60}
            self.send()

    def send(self):
        L = CAMS["list"]
        if self.now is not None:
            self.now.value = self.gen
        for j, (_, q) in enumerate(self.jobs):
            q.put(dict(gen=self.gen, want=self.want, cams=[dict(n=n, url=L[c["i"]][3], live="국도" not in n[:8], **{k: c[k] for k in ("from", "to")}) for k0, (n, c) in enumerate(self.cams.items()) if k0 % 3 == j]))

    def get(self):
        self.seen = time.time()
        if any(c["bad"] > 1 for c in self.cams.values()) and time.time() - self.fresh > 600:  # 영상 주소가 끊겼으면 새로 받는다
            self.fresh, old = time.time(), CAMS["list"]
            new = {(c[0], c[1]): i for i, c in enumerate(cctv(True))}
            with self.lock:
                self.cams = {n: {**c, "i": new[n, old[c["i"]][1]]} for n, c in self.cams.items() if (n, old[c["i"]][1]) in new}
                self.send()
        with self.lock:
            hits = sorted(self.hits.items(), key=lambda x: -x[1]["score"])[:40]
            return dict(on=bool(self.cams), ai=self.ai, cams=[dict(n=n, **c) for n, c in self.cams.items()], hits=[dict(id=k, **{a: h[a] for a in ("n", "t", "up", "color", "big", "score", "dark", "car", "ai")}, ts=[q[0] for q in h["clip"]]) for k, h in hits])


TRACK = Tracker()


class Handler(SimpleHTTPRequestHandler):
    timeout = 60

    def allowed(self):
        """이 컴퓨터는 그대로, 휴대폰은 접속 코드가 맞아야 통과한다. 통과 못 하면 여기서 답을 끝낸다"""
        host = self.headers.get("Host")
        if self.server.server_address[0] == "127.0.0.1":
            if host in HOSTS:
                return True
        elif PHONE and host == PHONE["host"]:
            got = [c.strip()[6:] for c in (self.headers.get("Cookie") or "").split(";") if c.strip().startswith("phone=")]
            if any(hmac.compare_digest(g.encode(), PHONE["code"].encode()) for g in got):
                return True
            u = urllib.parse.urlparse(self.path)
            key = urllib.parse.parse_qs(u.query).get("code", [""])[0]
            if self.command == "GET" and u.path == "/" and hmac.compare_digest(key.encode(), PHONE["code"].encode()):
                self.send_response(303)  # 코드를 쿠키로 옮기고 주소창에서 지운다
                self.send_header("Set-Cookie", f"phone={PHONE['code']}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=604800")
                self.send_header("Location", "/")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return False
        self.send_error(403)
        return False

    def send_json(self, body):
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):  # 이 화면에서 온 요청만 받는다
        name = self.path.rsplit("/", 1)[-1]
        size = int(self.headers.get("Content-Length") or 0)
        if not self.allowed():
            return
        if self.headers.get("Origin") != ("http://" if self.server.server_address[0] == "127.0.0.1" else "https://") + self.headers.get("Host"):
            return self.send_error(403)
        if self.path in ("/api/keep", "/api/finish"):
            with LOCK:
                try:
                    keep() if self.path == "/api/keep" else finish()
                except (OSError, ValueError, KeyError):
                    return self.send_error(500)
            return self.send_json(b"{}")
        if self.path == "/api/track" and size < 200_000:
            try:
                x = json.loads(self.rfile.read(size))
                if x.get("drop"):
                    with TRACK.lock:
                        TRACK.hits.pop(x["drop"], None)
                else:
                    TRACK.set(x)
            except ImportError as e:
                return self.send_json(json.dumps(dict(fail="영상 분석 도구가 없습니다: " + str(e.name))).encode())
            except (ValueError, KeyError, TypeError):
                return self.send_error(400)
            return self.send_json(b"{}")
        if not self.path.startswith("/api/save/") or name not in SAVED or size > 64_000_000:
            return self.send_error(404)
        body = self.rfile.read(size)
        try:
            json.loads(body)
        except ValueError:
            return self.send_error(400)
        with LOCK:  # 쓰다가 꺼져도 앞 기록이 남도록 새 파일에 쓰고 바꾼다
            if name == "session" and self.headers.get("X-Rev") != rev():  # 다른 기기가 먼저 바꿨다
                return self.send_error(409)
            os.makedirs(os.path.dirname(saved(name)), exist_ok=True)
            with open(saved(name) + ".new", "wb") as f:
                f.write(body)
                f.flush()
                os.fsync(f.fileno())
            os.replace(saved(name) + ".new", saved(name))
            now = rev()
        self.send_json(json.dumps(dict(rev=now)).encode())

    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if not self.allowed():
            return
        if path == "/api/rev":
            return self.send_json(json.dumps(rev()).encode())
        if path.startswith("/api/load/") and path[10:] in SAVED:
            body = b"null"
            if os.path.exists(saved(path[10:])):
                with open(saved(path[10:]), "rb") as f:
                    body = f.read()
            return self.send_json(body)
        if path == "/api/records":
            return self.send_json(json.dumps(records()).encode())
        old = re.fullmatch(r"/api/record/(\d{8}-\d{6})/(session|traffic)", path)
        if old:
            p, body = os.path.join(RECORDS, old[1], old[2] + ".json"), b"null"
            if os.path.exists(p):
                with open(p, "rb") as f:
                    body = f.read()
            return self.send_json(body)
        if path == "/api/traffic":
            ASKED[0] = time.time()
            self.send_json(json.dumps(STATE, ensure_ascii=False, separators=(",", ":")).encode())
        elif path == "/api/cctv":
            self.send_json(json.dumps(cctv(self.path.endswith("?fresh")), ensure_ascii=False).encode())
        elif path == "/api/track":
            self.send_json(json.dumps(TRACK.get(), ensure_ascii=False).encode())
        elif path.startswith("/api/track/"):
            no, _, near = path[11:].partition("/")
            h = TRACK.hits.get(int(no) if no.isdigit() else -1)
            if not h:
                return self.send_error(404)
            if near.isdigit() and int(near) >= len(h["clip"]):
                return self.send_error(404)
            jpg = h["clip"][int(near)][1] if near.isdigit() else h["jpg"][near == "near"]
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(jpg)))
            self.end_headers()
            self.wfile.write(jpg)
        elif path == "/api/clip":
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            try:
                got = clip(int(q["i"][0]), q["n"][0])
            except (OSError, ValueError, KeyError, StopIteration):
                got = None
            if not got:
                return self.send_error(404)
            body = got[1].encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/vnd.apple.mpegurl")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Seconds", str(round(got[0])))
            self.end_headers()
            self.wfile.write(body)
        elif path in PUBLIC and self.server.server_address[0] != "127.0.0.1" and "gzip" in (self.headers.get("Accept-Encoding") or ""):
            if path not in ZIPPED:
                with open(self.translate_path(path), "rb") as f:
                    ZIPPED[path] = gzip.compress(f.read(), 6)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Content-Length", str(len(ZIPPED[path])))
            self.end_headers()
            self.wfile.write(ZIPPED[path])
        elif path in PUBLIC or not path.startswith("/data"):
            super().do_GET()
        else:
            self.send_error(404)

    def do_HEAD(self):
        self.send_error(405)

    def translate_path(self, path):  # static 폴더와 공개 자료만 내보낸다. 키 파일은 나가지 않는다
        p = urllib.parse.urlparse(path).path
        if p in PUBLIC:
            return os.path.join(HERE, *p.split("/")[1:])
        self.directory = os.path.join(HERE, "static")
        return super().translate_path(path)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer.allow_reuse_address = os.name != "nt"  # 윈도에서는 켜 두면 서버 두 개가 같은 주소에 겹쳐 켜져 접속이 엉킨다
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/rev", timeout=5):
                ours = True
        except OSError:
            ours = False
        if not ours:
            sys.exit(f"{PORT}번 주소를 다른 프로그램이 쓰고 있어 켜지 못했습니다. 컴퓨터를 다시 시작한 뒤 켜 보세요.")
        if "--phone" in sys.argv:
            sys.exit("서버가 이미 켜져 있습니다. 먼저 켜진 서버 창을 닫고 다시 실행하세요.")
        print(f"서버가 이미 켜져 있어 그 화면을 엽니다: http://127.0.0.1:{PORT}", flush=True)
        if "--no-open" not in sys.argv:
            webbrowser.open(f"http://127.0.0.1:{PORT}")
        sys.exit()
    threading.Thread(target=traffic_loop, daemon=True).start()
    if "--phone" in sys.argv:
        at = (sys.argv[sys.argv.index("--phone") + 1:] or [""])[0]
        if not at or at.startswith("-"):  # 주소를 안 적으면 인터넷에 연결된 이 컴퓨터의 주소를 쓴다 (실제로 보내는 것은 없다)
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as x:
                x.connect(("8.8.8.8", 53))
                at = x.getsockname()[0]
        if at in ("0.0.0.0", "127.0.0.1"):
            sys.exit("--phone 뒤에는 휴대폰이 접속할 이 컴퓨터의 주소를 적으세요.")
        PHONE.update(host=f"{at}:{PORT}", code=code())
        c, k, mark = cert(at)
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.minimum_version = ssl.TLSVersion.TLSv1_2
        tls.load_cert_chain(c, k)
        phone = ThreadingHTTPServer((at, PORT), Handler)
        phone.daemon_threads = True
        phone.socket = tls.wrap_socket(phone.socket, server_side=True, do_handshake_on_connect=False)  # 암호 맞추기는 접속마다 따로 해서 한 접속이 전체를 막지 못한다
        phone.handle_error = lambda *a: None  # 인터넷에서 오는 잘못된 접속은 조용히 끊는다
        threading.Thread(target=phone.serve_forever, daemon=True).start()
        print(f"휴대폰 링크 (이 링크를 가진 사람은 누구나 들어옵니다): https://{at}:{PORT}/?code={PHONE['code']}\n인증서 지문 SHA-256: {mark}", flush=True)
    print(f"http://127.0.0.1:{PORT}  (끄려면 Ctrl+C)", flush=True)
    if "--no-open" not in sys.argv:
        webbrowser.open(f"http://127.0.0.1:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
