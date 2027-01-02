"""テスト用の架空のコースとログを作る。実際の走行ログやコース図は、公開リポジトリに入れないこと。"""
import datetime, io, json, math, struct, zipfile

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


def bon4(line, grips, start, la0=LA0, lo0=LO0, stops={}):
    """周ごとに grip（曲がる速さ）を変えて走ったログ。stops：{周: その周の途中で止まる秒数}。(中身, 計測線から計測線までの正しいラップタイム) を返す"""
    n = len(line)
    zero = min((i for i in range(n) if line[i - 1][0] < 0 <= line[i][0] and abs(line[i][1]) < 5))
    t, track, cross = 0.0, [], []
    vs = [speeds(line, g) for g in grips]
    for q, v in enumerate(vs):
        for j in range(n):
            i = (zero - 40 + j) % n  # 周の変わり目は、計測線の40m手前
            if i == zero: cross.append(t)
            track.append((t, *line[i], v[i])); t += 1 / v[i]
            if j == n // 2 and q + 1 in stops: track.append((t, *line[i], 0)); t += stops[q + 1]; track.append((t, *line[i], 0)); t += .2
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


def bnx4(runs):
    """デジスパイスⅣの本体メモリ。.bon4 の走行をいくつか入れる。区画の先頭512バイトは設定、記録は区画をまたがない"""
    out, page = [], bytearray()
    def put(b):
        nonlocal page
        if len(page) + len(b) > 3584: out.append(bytes(page).ljust(3584, b'\xff')); page = bytearray()
        page += b
    sep = lambda k: put(bytes([0xaa] * 7 + [7, k, 1, 0, 0] + [0xbb] * 4))
    for b in runs:
        sep(6)
        for i in range(8, len(b) - 25, 26):
            r = struct.unpack('<HHiiHHHHBBBBBB', b[i:i + 26])
            t = int(datetime.datetime(*r[7:13], tzinfo=datetime.timezone.utc).timestamp())
            put(struct.pack('<IHddffHH', t, 0xffff, r[2] / 1e7, r[3] / 1e7, 50.0, r[1] * .036, 0xffff, r[13] * 10) + b'\xff\xff')
        sep(4)
    out.append(bytes(page).ljust(3584, b'\xff'))
    return b''.join(b'\x63\x00\x3f\x10' + b'\xff' * 508 + p for p in out)


def rpm(v):
    """車速(m/s)から回転数。60km/h未満は2速、90km/h未満は3速、それ以上は4速（S2000のギア比）"""
    k = v * 3.6; return k * (2.045 if k < 60 else 1.481 if k < 90 else 1.161) * 4.1 * 1.16 * 1000 / 60 / 1.97 + 5


def racechrono(b, clock=0.5, hz=1):
    """.bon4 と同じ走行を RaceChrono で記録したもの。位置は1秒に hz 回（外付けGPSなら20）、車のデータは約0.7秒に1回。スマホの時計は clock 秒遅れている。
    アクセルは加速中が開、回転数はギアと車速から。(rczの中身, CSVの中身) を返す"""
    R = [struct.unpack('<HHiiHHHHBBBBBB', b[i:i + 26]) for i in range(8, len(b) - 25, 26)]
    T = [datetime.datetime(*r[7:13], tzinfo=datetime.timezone.utc).timestamp() + r[13] / 100 for r in R]
    n = len(R); at = lambda t: min(n - 1, max(0, round((t - T[0]) * 20)))
    gt = [math.ceil(T[0]) + i / hz for i in range((int(T[-1]) + 1 - math.ceil(T[0])) * hz)]
    ot = [T[0] + 1 + i * .73 for i in range(int((T[-1] - T[0] - 2) / .73))]
    spd = [R[at(t)][1] / 100 for t in ot]
    thr = [7 + 85 * (R[at(t + .2)][1] > R[at(t - .2)][1] + 20) for t in ot]
    ms = lambda a: struct.pack(f'<{len(a)}q', *(round((t - clock) * 1000) for t in a))
    dbl = lambda a: struct.pack(f'<{len(a)}d', *a)
    f = {'session.json': b'{}', 'channel_1_100_0_1_1': ms(gt),
         'channel_1_100_0_3_1': b''.join(struct.pack('<ii', round(R[at(t)][2] / 1e7 * 6e6), round(R[at(t)][3] / 1e7 * 6e6)) for t in gt),
         'channel_1_100_0_4_0': b''.join(struct.pack('<i', R[at(t)][1] * 10) for t in gt)}
    for i, v in ((4, spd), (10024, [rpm(s) for s in spd]), (10025, thr)):
        f[f'channel_5_200_{i}_1_1'] = ms(ot); f[f'channel2_5_200_{i}_{i}_3'] = dbl(v)
    z = io.BytesIO()
    with zipfile.ZipFile(z, 'w', zipfile.ZIP_DEFLATED) as q:
        for k, v in f.items(): q.writestr(k, v)
    out = ['This file is created using RaceChrono Pro ( http://racechrono.com/ ).', 'Format,3', 'Session title,"Test"', '',
           'timestamp,lap_number,device_update_rate,latitude,longitude,speed,rpm,speed,throttle_pos', 'unix time,,Hz,deg,deg,m/s,rpm,m/s,%', ',,100: gps,100: gps,100: gps,100: gps,200: obd,200: obd,200: obd']
    for i in range((len(gt) - 1) * 20 if hz == 1 else 0):
        t = gt[0] + i / 20; k = i // 20; w = i % 20 / 20; p, q = R[at(gt[k])], R[at(gt[k + 1])]; j = int((t - ot[0]) // .73)
        obd = ['', '', '']
        if 0 <= j < len(ot) - 1: u = (t - ot[j]) / .73; s = spd[j] + (spd[j + 1] - spd[j]) * u; obd = [f'{rpm(spd[j]) + (rpm(spd[j + 1]) - rpm(spd[j])) * u:.3f}', f'{s:.5f}', f'{thr[j] + (thr[j + 1] - thr[j]) * u:.4f}']
        out.append(','.join([f'{t - clock:.3f}', '', '1.0', f'{(p[2] + (q[2] - p[2]) * w) / 1e7:.7f}', f'{(p[3] + (q[3] - p[3]) * w) / 1e7:.7f}', f'{p[1] / 100:.3f}', *obd]))
    return z.getvalue(), '\n'.join(out).encode()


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


def sci(at, la0=LA0, lo0=LO0):
    """セクターの線。at：1周の中の割合"""
    out = ''
    for f in at:
        i = round(len(SHORT) * f); (ax, ay), (bx, by) = SHORT[i - 2], SHORT[i + 2]; h = math.hypot(bx - ax, by - ay); u, v = -(by - ay) / h * 9, (bx - ax) / h * 9; x, y = SHORT[i]
        out += ','.join(f'{q:.7f}' for q in (*to_geo(x - u, y - v, la0, lo0), *to_geo(x + u, y + v, la0, lo0))) + ',1\n'
    return out.encode()


def write(d):
    """d に一式を書き出し、正しいラップタイムを返す"""
    far = dict(la0=-20.0, lo0=-120.0)
    old, t_old = bon4(SHORT, [7, 8, 9, 10, 9.5], (2030, 4, 1, 1, 0, 0))
    new, t_new = bon4(SHORT, [6.5, 7.5, 9.2, 8.5], (2030, 5, 1, 1, 0, 0))
    long, t_long = bon4(LONG, [8, 9, 10], (2030, 6, 1, 1, 0, 0))
    away, t_away = bon4(SHORT, [8, 9, 10], (2030, 7, 1, 1, 0, 0), **far)
    rcz, csv = racechrono(new); rcz2, _ = racechrono(old); rcz20, _ = racechrono(new, hz=20)
    for name, b in {'gps20.rcz': rcz20, 'new.rcz': rcz, 'new.csv': csv, 'pc.bnx4': bnx4([old, new]), 'old.rcz': rcz2, 'old.bon4': old, 'new.bon4': new, 'long.bon4': long, 'away.bon4': away,
                    'short.pth': pth(SHORT), 'long.pth': pth(LONG), 'away.pth': pth(SHORT, **far),
                    'line.cln': cln(), 'away.cln': cln(**far), 'bad.sci': b'1.0,2.0\n3.0,4.0\n', 'sector.sci': sci([.3, .7]), 'far.sci': sci([.5], **far), 'short.txt': pth(SHORT)}.items():
        (d / name).write_bytes(b)
    return {'old': t_old, 'new': t_new, 'long': t_long, 'away': t_away}
