"""도로 CCTV 영상에서 움직이는 차를 골라 시각·진행 방향·색·크기를 잰다. 번호판은 읽지 않는다(화질이 모자란다).
배경(도로)과 다른 부분을 찾아 이어 붙인다. 고른 후보는 AI(Eye)가 차종을 한 번 더 본다."""
import colorsys, io, queue, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from scipy import ndimage as nd

FPS = 8
COLORS = {"white": "흰색", "silver": "은색·회색", "black": "검정", "red": "빨강", "blue": "파랑", "yellow": "노랑·주황", "green": "초록"}


def frames(data, t0, fps=FPS):
    """영상 조각을 풀어 (시각, 화면)을 차례로 낸다"""
    import av
    with av.open(io.BytesIO(data)) as c:
        v = c.streams.video[0]
        v.thread_type = "AUTO"
        first, last = None, -9.0
        for f in c.decode(v):
            if f.time is None:
                continue
            first = f.time if first is None else first
            t = f.time - first
            if t - last >= 1 / fps - .004:
                last = t
                w = 720 if f.width > 720 else f.width
                yield t0 + t, f.to_ndarray(format="rgb24", width=w, height=round(f.height * w / f.width / 2) * 2), f


def span(sl):
    """절반 크기 화면의 조각 위치를 (왼쪽, 위, 오른쪽, 아래)로"""
    return sl[1].start * 2, sl[0].start * 2, sl[1].stop * 2, sl[0].stop * 2


def hue(rgb):
    h = colorsys.rgb_to_hsv(*(float(v) / 255 for v in rgb))[0] * 360
    return "red" if h < 16 or h > 335 else "yellow" if h < 68 else "green" if h < 170 else "blue" if h < 265 else "red"


def color(px, road):
    """차 부분의 화소에서 색 이름을 정한다. road: 그 자리 도로의 밝기 (그늘과 노출을 맞추는 기준)"""
    a = px.astype(np.float32)
    mx, mn = a.max(1), a.min(1)
    sat, val = (mx - mn) / np.maximum(mx, 1), mx
    vivid = (sat > .38) & (val > 55)
    if vivid.mean() > .24:
        return hue(np.median(a[vivid], 0))
    p60, p85 = np.percentile(val, (60, 85))                                # 흰 차는 지붕이나 유리가 어두워도 밝은 면이 남는다
    if p85 >= min(222, road * 1.5) and p60 >= min(100, road * .7):
        return "white"
    return "black" if p60 < min(95, road * .72) else "silver"


def middle(keep):
    """여러 장의 가운데 값 (np.median 과 같은 값을 더 빨리)"""
    a = np.stack(keep, -1)
    n = a.shape[-1]
    a = np.partition(a, (n // 2 - 1, n // 2), axis=-1)
    return a[..., n // 2].astype(np.int16) if n % 2 else (a[..., n // 2 - 1].astype(np.int16) + a[..., n // 2]) // 2


def grow(m):
    """상하좌우로 한 칸 넓힌다"""
    o = m.copy()
    o[1:] |= m[:-1]
    o[:-1] |= m[1:]
    o[:, 1:] |= m[:, :-1]
    o[:, :-1] |= m[:, 1:]
    return o


def trim(m):
    """상하좌우로 한 칸 깎는다. 화면 밖은 빈 곳으로 본다"""
    o = np.zeros_like(m)
    o[1:-1, 1:-1] = m[1:-1, 1:-1] & m[:-2, 1:-1] & m[2:, 1:-1] & m[1:-1, :-2] & m[1:-1, 2:]
    return o


def tidy(m):
    """점 같은 잡티를 지우고 벌어진 틈을 메운다"""
    return trim(trim(grow(grow(grow(trim(m))))))


class Watcher:
    """카메라 한 대. feed 로 영상 조각을 순서대로 넣으면 지나간 차 목록을 돌려준다"""

    def __init__(self):
        self.keep, self.bg, self.live, self.at, self.sizes = [], None, [], 0.0, []

    def feed(self, data, t0):
        got, buf = [], []
        for t, im, f in frames(data, t0):
            buf.append((t, im, f))
        if not buf:
            return got
        for t, im, _ in buf:
            if abs(t - self.at) >= 1.8:                                     # 2초에 한 장씩 모아 배경을 만든다
                self.at = t
                self.keep.append(im[::2, ::2])
        self.keep = self.keep[-40:]
        if len(self.keep) < 6:
            return got
        self.bg = middle(self.keep)
        for t, im, f in buf:
            got += self.step(t, im, f)
        return got

    def step(self, t, im, raw):
        s = im[::2, ::2].astype(np.int16)
        if s.shape != self.bg.shape:
            self.keep, self.live = [], []
            return []
        d = s - self.bg
        d -= np.median(d.reshape(-1, 3)[::17], 0).astype(np.int16)          # 화면 전체가 밝아지거나 어두워진 만큼은 뺀다
        m = (d > 26).any(2) | (d < -26).any(2)
        if m.mean() > .25:                                                 # 카메라가 돌거나 흔들린 순간
            self.live = []
            return []
        m = tidy(m)
        lab, n = nd.label(m)
        spots = []
        for i, sl in enumerate(nd.find_objects(lab), 1):
            h, w = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
            if h < 4 or w < 4:
                continue
            part = lab[sl] == i
            a = int(part.sum())
            if a >= 22 and a / (h * w) > .3:
                spots.append((sl[1].start + w / 2, sl[0].start + h / 2, a, sl, part))
        return self.link(t, spots, im, raw)

    def link(self, t, spots, im, raw):
        pairs = []
        for i, k in enumerate(self.live):
            dt = t - k["t"]
            x, y = k["x"] + k["vx"] * dt, k["y"] + k["vy"] * dt
            gate = 7 + 1.1 * np.sqrt(k["a"]) + (0 if len(k["pts"]) > 2 else 14)
            for j, q in enumerate(spots):
                r = np.hypot(q[0] - x, q[1] - y)
                if r < gate and .3 < q[2] / k["a"] < 3.3:
                    pairs.append((r / gate + abs(np.log(q[2] / k["a"])) * .3, i, j))
        ui, uj = set(), set()
        for _, i, j in sorted(pairs):
            if i in ui or j in uj:
                continue
            ui.add(i), uj.add(j)
            k, q = self.live[i], spots[j]
            dt = max(1e-3, t - k["t"])
            f = .5 if len(k["pts"]) > 1 else 1
            k["vx"] += ((q[0] - k["x"]) / dt - k["vx"]) * f
            k["vy"] += ((q[1] - k["y"]) / dt - k["vy"]) * f
            k.update(t=t, x=q[0], y=q[1], a=q[2])
            k["pts"].append((t, q[0], q[1], q[2], span(q[3]), raw))
            self.look(k, q, im)
        for j, q in enumerate(spots):
            if j not in uj:
                k = dict(t=t, x=q[0], y=q[1], a=q[2], vx=0., vy=0., pts=[(t, q[0], q[1], q[2], span(q[3]), raw)], views=[])
                self.look(k, q, im)
                self.live.append(k)
        end = [k for k in self.live if t - k["t"] > .7]
        self.live = [k for k in self.live if t - k["t"] <= .7]
        return [r for r in map(self.finish, end) if r]

    def look(self, k, q, im):
        """크게 보인 장면 몇 개만 남겨 색을 잰다"""
        x, y, a, sl, part = q
        H, W = im.shape[0] // 2, im.shape[1] // 2
        if sl[0].start < 2 or sl[1].start < 2 or sl[0].stop > H - 2 or sl[1].stop > W - 2:
            return
        if len(k["views"]) >= 5 and a <= k["views"][-1][0]:
            return
        full = im[sl[0].start * 2:sl[0].stop * 2, sl[1].start * 2:sl[1].stop * 2]
        mask = np.repeat(np.repeat(nd.binary_erosion(part, iterations=1) if a > 60 else part, 2, 0), 2, 1)[:full.shape[0], :full.shape[1]]
        mask[int(mask.shape[0] * .72):] = False                             # 아래쪽은 그림자와 바퀴
        road = self.bg[sl][part].max(1).mean()
        px = full[mask]
        if len(px) < 12:
            return
        k["views"].append((a, color(px, road), None, np.median(px, 0), (x, y), road, im, (sl[1].start * 2, sl[0].start * 2, sl[1].stop * 2, sl[0].stop * 2)))
        k["views"].sort(key=lambda v: -v[0])
        del k["views"][5:]

    def finish(self, k):
        p = k["pts"]
        if len(p) < 6 or not k["views"]:
            return None
        dx, dy = p[-1][1] - p[0][1], p[-1][2] - p[0][2]
        far = np.hypot(dx, dy)
        path = sum(np.hypot(b[1] - a[1], b[2] - a[2]) for a, b in zip(p, p[1:]))
        if far < max(32, 1.7 * np.sqrt(max(q[3] for q in p))) or far / max(path, 1) < .8:
            return None
        votes = {}
        for a, c, *_ in k["views"]:
            votes[c] = votes.get(c, 0) + a
        c = max(votes, key=votes.get)
        a, _, _, rgb, (x, y), road, im, box = k["views"][0]
        return dict(t=(p[0][0] + p[-1][0]) / 2, up=bool(dy < 0), dx=float(dx), dy=float(dy), color=c, sure=votes[c] / sum(votes.values()), area=a, y=float(y), x=float(x), rgb=[int(v) for v in rgb], road=float(road), im=im, box=box, pts=[(q[0], q[4], q[5]) for q in p], big=self.big(a, y, dy < 0))

    def big(self, a, y, up):
        """같은 카메라, 같은 방향, 비슷한 높이에서 본 다른 차보다 두 배 넘게 크면 대형차. 비교할 차가 적으면 모름"""
        near = [q[0] for q in self.sizes if q[2] == up and abs(q[1] - y) < 30]
        self.sizes = (self.sizes + [(a, y, up)])[-300:]
        return bool(a > 2 * np.median(near)) if len(near) >= 6 else None


NEAR = {("white", "silver"): .55, ("silver", "black"): .5, ("red", "yellow"): .4}
PLAIN = {"white", "silver", "black"}


def score(r, want, span):
    """찾는 차와 닮은 정도 0~1. 색, 크기, 지나갈 법한 시간대를 본다. 카메라마다 밝기가 달라 색조를 자세히 비교하면 오히려 틀린다"""
    c = want.get("color")
    s = 1.0 if not c or c == r["color"] else NEAR.get((c, r["color"]), NEAR.get((r["color"], c), 0))
    if c and c not in PLAIN and r["color"] in ("silver", "black"):           # 짙은 남색처럼 어두운 유채색은 색 기운이 있을 때만 남긴다
        s = .5 if max(r["rgb"]) > 1.3 * min(r["rgb"]) + 6 and hue(r["rgb"]) == c else 0
    if c == r["color"]:
        s *= .7 + .3 * r["sure"]
    if want.get("size"):
        s *= .8 if r["big"] is None else 1 if r["big"] == (want["size"] == "big") else .5
    return s * (1 if r["t"] <= span[1] else .75)


def get(url, limit=30_000_000):
    if not url.startswith("https://"):
        raise ValueError("https")
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "road-tool"}), timeout=15) as r:
        return r.url, r.read(limit)


def playlist(url):
    """(첫 번호, [(끝에서부터의 시작 초, 길이, 주소)])"""
    for _ in range(3):
        base, b = get(url, 2_000_000)
        rows = b.decode("utf-8", "replace").splitlines()
        if any(x.startswith("#EXTINF") for x in rows):
            break
        url = urllib.parse.urljoin(base, next(x for x in rows if x and x[0] != "#"))
    out, d, seq = [], 0.0, 0
    for x in rows:
        if x.startswith("#EXT-X-MEDIA-SEQUENCE:"):
            seq = int(x.split(":")[1])
        elif x.startswith("#EXTINF:"):
            d = float(x[8:].split(",")[0])
        elif x and x[0] != "#":
            out.append((d, urllib.parse.urljoin(base, x)))
    left, res = sum(d for d, _ in out), []
    for d, u in out:
        res.append((left, d, u))
        left -= d
    return seq, res


def jpeg(im, box):
    from PIL import Image, ImageDraw
    p, out = Image.fromarray(im), []
    w = min(p.width, int(max((box[2] - box[0]) * 1.7, (box[3] - box[1]) * 2.4, 130)))
    h = min(p.height, w * 2 // 3)
    x, y = (max(0, min(n - m, (a + b) // 2 - m // 2)) for a, b, n, m in ((box[0], box[2], p.width, w), (box[1], box[3], p.height, h)))
    near = p.crop((x, y, x + w, y + h)).resize((420, 280), Image.BICUBIC)
    ImageDraw.Draw(p).rectangle([box[0] - 5, box[1] - 5, box[2] + 5, box[3] + 5], outline=(255, 179, 64), width=3)
    for q in (p, near):                                                     # 전체 장면(방향 확인용)과 확대 사진
        b = io.BytesIO()
        q.save(b, "JPEG", quality=84)
        out.append(b.getvalue())
    return out


def views(pts, most=14):
    """차를 따라가며 원본 화질에서 잘라 낸 장면들 [(시각, 사진, 차 위치)]. 가장 크게 보인 순서도 함께 준다"""
    from PIL import Image
    b = np.array([q[1] for q in pts], float)
    size = np.maximum(b[:, 2] - b[:, 0], (b[:, 3] - b[:, 1]) * 1.5)
    i0 = int(np.argmax(size >= .3 * size.max()))                            # 너무 멀어 점처럼 보이는 앞부분은 뺀다
    i1 = len(size) - int(np.argmax(size[::-1] >= .3 * size.max()))
    mid = nd.gaussian_filter1d(np.stack([(b[:, 0] + b[:, 2]) / 2, (b[:, 1] + b[:, 3]) / 2, size], 1), 1.2, axis=0, mode="nearest")
    out, big = [], []
    for i in sorted({int(v) for v in np.linspace(i0, i1 - 1, min(most, i1 - i0))}):
        t, box, f = pts[i]
        im = Image.fromarray(f.to_ndarray(format="rgb24"))
        z = im.width / 720 if im.width > 720 else 1.0
        w = min(im.width, max(mid[i, 2] * 1.6, 90) * z)
        h = w * 2 / 3
        x, y = mid[i, 0] * z - w / 2, mid[i, 1] * z - h / 2
        x, y = max(0, min(im.width - w, x)), max(0, min(im.height - h, y))
        k = 660 / w
        p = im.crop((round(x), round(y), round(x + w), round(y + h))).resize((660, 440), Image.BICUBIC)
        out.append((t, p, ((box[0] * z - x) * k, (box[1] * z - y) * k, (box[2] * z - x) * k, (box[3] * z - y) * k)))
        edge = box[0] < 6 or box[1] < 6 or box[2] > 714 or box[3] * z > im.height - 6 * z
        big.append(size[i] * (.5 if edge else 1))
    return out, list(np.argsort(big)[::-1])


def follow(shots):
    """확대 장면에 사각형을 친다. [(시각, 사진)]"""
    from PIL import ImageDraw, ImageFilter
    out = []
    for i, (t, p, b) in enumerate(shots):
        p = p.filter(ImageFilter.UnsharpMask(2, 70, 2))
        ImageDraw.Draw(p).rectangle([b[0] - 6, b[1] - 6, b[2] + 6, b[3] + 6], outline=(255, 179, 64), width=3)
        o = io.BytesIO()
        p.save(o, "JPEG", quality=84)
        out.append((t, o.getvalue()))
    return out


class Eye:
    """차량 인식 AI (Faster R-CNN MobileNetV3, COCO 로 학습). 잘라 낸 사진이 정말 차인지, 승용차·화물차·버스 중 무엇인지 본다. 세부 차종과 번호는 모른다"""
    FILE = "fasterrcnn_mobilenet_v3_large_fpn-fb6a3cc7.pth"
    KIND = {3: "car", 6: "bus", 8: "truck", 4: "moto"}

    def __init__(self, threads=2):
        import os
        import torch
        from torchvision.models.detection import fasterrcnn_mobilenet_v3_large_fpn as make
        torch.set_num_threads(threads)
        self.torch = torch
        self.net = make(weights=None, weights_backbone=None, min_size=360, max_size=540, box_score_thresh=.15)
        self.net.load_state_dict(torch.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), "model", self.FILE), map_location="cpu", weights_only=True))
        self.net.eval()

    def look(self, shots):
        """[(종류, 확신, 상자)] 사진마다 하나. 움직인 부분과 겹치는 차만 본다. 없으면 (None, 0, None)"""
        x = [self.torch.from_numpy(np.array(p)).permute(2, 0, 1).float() / 255 for _, p, _ in shots]
        with self.torch.inference_mode():
            res = self.net(x)
        out = []
        for (_, _, b), r in zip(shots, res):
            best = (None, 0.0, None)
            for q, l, s in zip(r["boxes"].tolist(), r["labels"].tolist(), r["scores"].tolist()):
                w, h = min(b[2], q[2]) - max(b[0], q[0]), min(b[3], q[3]) - max(b[1], q[1])
                if l in self.KIND and w > 0 and h > 0:
                    lap = w * h / ((b[2] - b[0]) * (b[3] - b[1]) + (q[2] - q[0]) * (q[3] - q[1]) - w * h)
                    if lap > .3 and s > best[1]:
                        best = (self.KIND[l], s, q)
            out.append(best)
        return out

    def judge(self, shots):
        """(종류, 차로 보이는가). 승용(car)과 화물·버스·승합(big)의 차이가 뚜렷할 때만 종류를 말한다.
        실제 영상 68대로 맞춰 보니 37대를 판정해 36대가 맞았고, 못 알아보는 진짜 차도 있어 후보를 버리는 데는 쓰지 않는다"""
        d = dict(car=0.0, big=0.0)
        for k, s, _ in self.look(shots):
            if k:
                d["car" if k in ("car", "moto") else "big"] += s / len(shots)
        gap = d["car"] - d["big"]
        return ("car" if gap > 0 else "big") if abs(gap) >= .35 else None, d["car"] + d["big"] >= .1


def closeups(pts, order, times):
    """AI에 보일 사진: 가장 잘 보인 두 장면을 좁게와 넓게 잘라 네 장"""
    from PIL import Image
    out = []
    for i in order[:2]:
        _, b, f = next(q for q in pts if q[0] == times[i])
        im = Image.fromarray(f.to_ndarray(format="rgb24"))
        z = im.width / 720 if im.width > 720 else 1.0
        for zoom in (1.6, 2.6):
            w = min(im.width, max(b[2] - b[0], (b[3] - b[1]) * 1.5, 56) * zoom * z)
            h = w * 2 / 3
            x, y = max(0, min(im.width - w, (b[0] + b[2]) / 2 * z - w / 2)), max(0, min(im.height - h, (b[1] + b[3]) / 2 * z - h / 2))
            k, o = 540 / w, io.BytesIO()
            im.crop((round(x), round(y), round(x + w), round(y + h))).resize((540, 360), Image.LANCZOS).save(o, "JPEG", quality=92)
            out.append((o.getvalue(), ((b[0] * z - x) * k, (b[1] * z - y) * k, (b[2] * z - x) * k, (b[3] * z - y) * k)))
    return out


def judge(inq, outq, gen):
    """AI 확인만 맡는 프로그램. 느리거나 없어도 추적은 그대로 돈다"""
    from multiprocessing import parent_process
    from PIL import Image
    boss = parent_process()
    try:
        eye = Eye(3)
    except Exception as x:
        outq.put(dict(kind="ai", gen=-1, ok=False, why=type(x).__name__))
        return
    outq.put(dict(kind="ai", gen=-1, ok=True))
    while boss is None or boss.is_alive():
        try:
            no, g, shots = inq.get(timeout=5)
        except queue.Empty:
            continue
        if g != gen.value:
            continue
        try:
            k, seen = eye.judge([(0, Image.open(io.BytesIO(p)).convert("RGB"), b) for p, b in shots])
            outq.put(dict(kind="ai", gen=g, no=no, car=k, seen=seen))
        except Exception as x:
            print("AI 확인 오류:", type(x).__name__, flush=True)


def worker(inq, outq):
    """맡은 카메라를 돌아가며 새 영상 조각을 분석한다. 조건에 맞지 않는 차는 여기서 바로 버린다"""
    cams, want, gen = {}, {}, 0
    pool = ThreadPoolExecutor(4)
    from multiprocessing import parent_process
    boss = parent_process()
    while boss is None or boss.is_alive():                                  # 서버가 꺼지면 같이 끝난다
        busy = False
        try:
            while True:
                m = inq.get(timeout=.01 if cams else 5)
                if m is None:
                    return
                if m["gen"] != gen:
                    cams = {}
                want, gen = m["want"], m["gen"]
                cams = {c["n"]: {**cams.get(c["n"], dict(w=Watcher(), next=None, todo=[], poll=0.0, cars=0, upto=0.0, bad=0)), **c} for c in m["cams"]}
        except queue.Empty:
            pass
        for n, c in sorted(cams.items(), key=lambda x: x[1]["from"]):
            try:
                if not c["todo"] and time.time() - c["poll"] > min(60, (8 if c["live"] else 15) * (1 + c["bad"])) and time.time() > c["from"] - 60:
                    c["poll"] = time.time()
                    seq, L = playlist(c["url"])
                    if c["next"] is not None and not seq <= c["next"] <= seq + len(L):
                        c["next"], c["w"].live = None, []
                    for i, (left, d, u) in enumerate(L):
                        t0 = c["poll"] - left
                        if (c["next"] is None or seq + i >= c["next"]) and t0 + d > c["from"] - 60 and t0 < c["to"] + 900:
                            c["todo"].append((t0, d, u))
                    c["next"], c["bad"] = seq + len(L), 0
                if c["todo"]:
                    busy = True
                    c["get"] = c.get("get", {})
                    for s in c["todo"][:3]:
                        if s[2] not in c["get"]:
                            c["get"][s[2]] = pool.submit(get, s[2])
                    t0, d, u = c["todo"].pop(0)
                    data = c["get"].pop(u).result()[1]
                    for r in c["w"].feed(data, t0):
                        c["cars"] += 1
                        if r["t"] < c["from"] - 60:
                            continue
                        k = score(r, want, (c["from"], c["to"]))
                        if k >= .4:
                            shots, order = views(r["pts"])
                            outq.put(dict(gen=gen, kind="hit", base=score(r, {**want, "size": ""}, (c["from"], c["to"])), ai=closeups(r["pts"], order, [q[0] for q in shots]), n=n, t=r["t"], up=r["up"], color=r["color"], big=r["big"], score=round(k, 3), dark=r["road"] < 50, jpg=jpeg(r["im"], r["box"]), clip=follow(shots)))
                    c["upto"] = t0 + d
                    outq.put(dict(gen=gen, kind="cam", n=n, cars=c["cars"], upto=c["upto"], todo=len(c["todo"]), bad=0))
            except Exception as x:                                          # 한 카메라가 끊겨도 나머지는 계속 본다
                c["bad"] += 1
                c["todo"] = []
                outq.put(dict(gen=gen, kind="cam", n=n, cars=c["cars"], upto=c["upto"], todo=0, bad=c["bad"], why=type(x).__name__))
        if not busy:
            time.sleep(.5)
