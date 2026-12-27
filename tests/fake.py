"""テスト用の架空のコースとログを作る。実際の走行ログやコース図は、公開リポジトリに入れないこと。"""
import math, struct, datetime

LA0, LO0 = 10.0, 150.0  # 太平洋の真ん中
KY = 111320.0


def to_geo(x, y, la0=LA0, lo0=LO0):
    return la0 + y / KY, lo0 + x / (KY * math.cos(math.radians(la0)))


def course(corners, step=1.0):
    """[(x, y, 半径)] の角を丸めてつないだ閉じたコース。1mごとの点を返す"""
    n, line = len(corners), []
    for i in range(n):
        (ax, ay, _), (bx, by, r), (cx, cy, _) = corners[i - 1], corners[i], corners[(i + 1) % n]
        u = math.atan2(ay - by, ax - bx); v = math.atan2(cy - by, cx - bx)
        d = (v - u + math.pi) % (2 * math.pi) - math.pi
        t = r / math.tan(abs(d) / 2)
        p, q = (bx + t * math.cos(u), by + t * math.sin(u)), (bx + t * math.cos(v), by + t * math.sin(v))
        h = r / math.sin(abs(d) / 2); m = u + d / 2; ox, oy = bx + h * math.cos(m), by + h * math.sin(m)
        a0 = math.atan2(p[1] - oy, p[0] - ox); a1 = math.atan2(q[1] - oy, q[0] - ox)
        da = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        k = max(2, int(abs(da) * r / step))
        line += [(ox + r * math.cos(a0 + da * j / k), oy + r * math.sin(a0 + da * j / k)) for j in range(k + 1)]
    out, rest = [], 0.0
    for i in range(len(line)):
        (ax, ay), (bx, by) = line[i], line[(i + 1) % len(line)]
        L = math.hypot(bx - ax, by - ay)
        s = rest
        while s < L:
            out.append((ax + (bx - ax) * s / L, ay + (by - ay) * s / L)); s += step
        rest = s - L
    return out


# 計測線は x=0 の縦線（最初の直線の途中）。ショートとロングは、最初の直線と右下を共有する
SHORT = course([(-150, 0, 25), (250, 0, 30), (250, 160, 18), (90, 160, 25), (60, 70, 30), (-150, 110, 22)])
LONG = course([(-150, 0, 25), (650, 0, 40), (650, 300, 30), (90, 300, 35), (60, 70, 30), (-150, 110, 22)])


def speeds(line, grip, vmax=33.0, acc=3.0, brk=7.0):
    n, v = len(line), []
    for i in range(n):
        a, b, c = line[i - 6], line[i], line[(i + 6) % n]
        h = math.atan2(c[1] - b[1], c[0] - b[0]) - math.atan2(b[1] - a[1], b[0] - a[0])
        k = abs((h + math.pi) % (2 * math.pi) - math.pi) / 6
        v.append(min(vmax, math.sqrt(grip / max(k, 1e-6))))
    for _ in range(2):
        for i in range(n): v[i] = min(v[i], math.sqrt(v[i - 1] ** 2 + 2 * acc))
        for i in reversed(range(n)): v[i] = min(v[i], math.sqrt(v[(i + 1) % n] ** 2 + 2 * brk))
    return v


def bon4(line, grips, start, la0=LA0, lo0=LO0):
    """周ごとに grip（曲がる速さ）を変えて走ったログ。(中身, 計測線から計測線までの正しいラップタイム) を返す"""
    n = len(line)
    zero = min((i for i in range(n) if line[i - 1][0] < 0 <= line[i][0] and abs(line[i][1]) < 5))
    t, track, cross = 0.0, [], []
    vs = [speeds(line, g) for g in grips]
    for q, v in enumerate(vs):
        for j in range(n):
            i = (zero - 40 + j) % n  # 周の変わり目は、計測線の40m手前
            if i == zero: cross.append(t)
            track.append((t, *line[i], v[i])); t += 1 / v[i]
    for j in range(80):
        i = (zero - 40 + j) % n
        if i == zero: cross.append(t)
        track.append((t, *line[i], vs[-1][i])); t += 1 / vs[-1][i]
    when = datetime.datetime(*start)
    out, k, T = [b'\0' * 8], 0, 0.0
    while T < track[-1][0]:
        while track[k + 1][0] <= T: k += 1
        a, b = track[k], track[k + 1]; f = (T - a[0]) / (b[0] - a[0])
        x, y, v = (a[c] + (b[c] - a[c]) * f for c in (1, 2, 3))
        la, lo = to_geo(x, y, la0, lo0); w = when + datetime.timedelta(seconds=T)
        out.append(struct.pack('<HHiiHHH', 0, round(v * 100), round(la * 1e7), round(lo * 1e7), 0, 0, 0)
                   + struct.pack('<HBBBBBB', w.year, w.month, w.day, w.hour, w.minute, w.second, round(w.microsecond / 1e4) % 100))
        T = round(T + .05, 2)
    return b''.join(out), [b - a for a, b in zip(cross, cross[1:])]


def pth(line, half=5.0, la0=LA0, lo0=LO0):
    """コースの両端の線"""
    n, s = len(line), ''
    for side in (-half, half):
        pts = []
        for i in range(0, n, 4):
            a, b = line[i - 2], line[(i + 2) % n]; h = math.hypot(b[0] - a[0], b[1] - a[1])
            la, lo = to_geo(line[i][0] - (b[1] - a[1]) / h * side, line[i][1] + (b[0] - a[0]) / h * side, la0, lo0)
            pts.append(f'{lo:.7f},{la:.7f}')
        s += '<path>\n' + '\n'.join(pts) + '\n</path>\n'
    return s.encode()


def cln(x=0.0, half=9.0, la0=LA0, lo0=LO0):
    p = [*to_geo(x, -half, la0, lo0), *to_geo(x, half, la0, lo0)]
    return ('1\n' + '\n'.join(f'{v:.7f}' for v in p) + '\n').encode()


def write(d):
    """d に一式を書き出し、正しいラップタイムを返す"""
    far = dict(la0=-20.0, lo0=-120.0)
    old, t_old = bon4(SHORT, [7, 8, 9, 10, 9.5], (2030, 4, 1, 1, 0, 0))
    new, t_new = bon4(SHORT, [6.5, 7.5, 9.2, 8.5], (2030, 5, 1, 1, 0, 0))
    long, t_long = bon4(LONG, [8, 9, 10], (2030, 6, 1, 1, 0, 0))
    away, t_away = bon4(SHORT, [8, 9, 10], (2030, 7, 1, 1, 0, 0), **far)
    for name, b in {'old.bon4': old, 'new.bon4': new, 'long.bon4': long, 'away.bon4': away,
                    'short.pth': pth(SHORT), 'long.pth': pth(LONG), 'away.pth': pth(SHORT, **far),
                    'line.cln': cln(), 'away.cln': cln(**far), 'sector.sci': b'1.0,2.0\n3.0,4.0\n', 'short.txt': pth(SHORT)}.items():
        (d / name).write_bytes(b)
    return {'old': t_old, 'new': t_new, 'long': t_long, 'away': t_away}
