"""4つのページの自動テスト。架空のコースとログ、模擬のYouTubeを使う。
使い方: pip install playwright && playwright install chromium && python tests/run.py [名前の一部]"""
import functools, http.server, json, pathlib, re, sys, tempfile, threading, traceback, datetime
from playwright.sync_api import sync_playwright
import fake

ROOT = pathlib.Path(__file__).resolve().parent.parent
D = pathlib.Path(tempfile.mkdtemp())
TRUE = fake.write(D)
F = lambda *n: [str(D / x) for x in n]
ALL = F('short.pth', 'long.pth', 'away.pth', 'line.cln', 'away.cln')

# 模擬のYouTube。再生を指示してから動き出すまでの遅れ（wait）を、動画ごとに変えられる
STUB = '''<meta charset=utf-8><p id=o></p><script>
const wait=location.pathname.includes('SLOW')?900:location.pathname.includes('FAST')?100:0;
const late=location.pathname.includes('LATE')?600:0;let t=+(new URL(location.href).searchParams.get('start')||0),s=5,r=1,l=performance.now();
const snd=o=>parent.postMessage(JSON.stringify(o),'*'),tick=()=>{const n=performance.now();if(s===1)t+=(n-l)/1000*r;l=n;o.textContent=t.toFixed(3)};
const set=v=>{tick();s=v;snd({event:'onStateChange',info:s})};let w=0;const go=()=>{clearTimeout(w);if(!wait){set(1);return}set(3);w=setTimeout(()=>set(1),wait)};
setInterval(()=>{tick();const i={playbackRate:r};if(s===1){i.currentTime=t;i.currentTimeLastUpdated_=Date.now()/1000}setTimeout(()=>s===1&&snd({event:'infoDelivery',info:i}),late)},200);
onmessage=e=>{const d=JSON.parse(e.data),a=(d.args||[])[0];tick();if(d.event==='listening'){snd({event:'onReady'});snd({event:'infoDelivery',info:{currentTime:t,playerState:s,videoData:{title:'題名 '+location.pathname.slice(-11),author:'だれか'}}})}
if(d.func==='playVideo')go();if(d.func==='pauseVideo'){clearTimeout(w);set(2);snd({event:'infoDelivery',info:{currentTime:t}})}if(d.func==='seekTo'){t=a;if(s===1)go()}if(d.func==='setPlaybackRate')r=a}</script>'''

TESTS = []
test = lambda f: (TESTS.append(f), f)[1]


class Site(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


def eq(a, b, what=''):
    assert a == b, f'{what} 期待 {b!r} / 実際 {a!r}'


class Env:
    def __init__(self, browser, url):
        self.b, self.url, self.ctxs, self.errors, self.wx, self.net = browser, url, [], [], [], True

    # 天気の模擬。気温はその日の時刻（世界時）+10℃、ずっとくもり
    def weather(self, r):
        self.wx.append(r.request.url)
        if not self.net: return r.abort()
        t = int(datetime.datetime.fromisoformat(re.search(r'start_date=([\d-]+)', r.request.url)[1] + 'T00:00+00:00').timestamp())
        r.fulfill(json={'hourly': {'time': [t + i * 3600 for i in range(24)], 'temperature_2m': [i + 10 for i in range(24)], 'weather_code': [3] * 24}}, headers={'Access-Control-Allow-Origin': '*'})

    def page(self, name, w=393, h=790, sw=False, init=None):
        c = self.b.new_context(viewport={'width': w, 'height': h}, service_workers='allow' if sw else 'block')
        self.ctxs.append(c)
        c.route('**://www.youtube.com/**', lambda r: r.fulfill(body=STUB, content_type='text/html'))
        c.route('**://www.youtube.com/oembed**', lambda r: r.fulfill(json={'title': '問い合わせた題名', 'author_name': 'だれか'}, headers={'Access-Control-Allow-Origin': '*'}))
        c.route('**://i.ytimg.com/**', lambda r: r.abort())
        c.route('**open-meteo.com/v1/**', self.weather)
        if init: c.add_init_script(init)
        g = c.new_page(); g.on('pageerror', lambda e: self.errors.append(str(e)))
        g.goto(self.url + name); g.wait_for_timeout(400)
        return g

    def close(self):
        for c in self.ctxs: c.close()


def until(g, js, what='', ms=6000):
    try: g.wait_for_function(js, timeout=ms)
    except Exception: raise AssertionError(f'{what or js} にならない')


def log_player(e, log='old.bon4', files=ALL, **k):
    g = e.page('log.html', **k); g.click('#vph button')
    if files: g.set_input_files('#fCrs', files); until(g, "document.querySelector('#crsNote').textContent.includes('追加')")
    if log: g.set_input_files('#fLog', F(log)); until(g, "document.querySelectorAll('#laps button').length>0")
    return g


def log_diff(e, past='old.bon4', now='new.bon4', files=ALL, **k):
    g = e.page('day.html', **k); g.evaluate("localStorage.setItem('digestAuto','0')"); g.click('#empty button')
    if files: g.set_input_files('#fCrs', files); until(g, "document.querySelector('#crsNote').textContent.includes('追加')")
    for i, f in (('Past', past), ('Now', now)):
        if f: g.set_input_files('#f' + i, F(f)); until(g, f"document.querySelector('#s{i}').textContent.includes('ベスト')")
    return g


laps = lambda g: [float(t.split('\n')[1]) for t in g.locator('#laps button').all_inner_texts()]
picked = lambda g: [g.eval_on_selector(f'.crsPick select[data-k={k}]', 'e=>e.selectedOptions[0].text') for k in ('pth', 'cln')]


def close_to(a, b, tol=.03):
    assert len(a) == len(b) and all(abs(x - y) <= tol for x, y in zip(a, b)), f'期待 {b} / 実際 {a}'


# ===== ログの解析 =====
@test
def ラップタイムが正しい(e):
    for log in ('old', 'new', 'long', 'away'):
        close_to(laps(log_player(e, log + '.bon4')), [round(t, 2) for t in TRUE[log]])


@test
def コース図がなくても使える(e):
    g = log_player(e, files=[]); assert '仮の位置' in g.inner_text('#msg')
    assert len(laps(g)) >= len(TRUE['old']) - 1


# ===== コース図の保管と自動選択 =====
@test
def 走った場所に合うコース図を選ぶ(e):
    for log, want in (('old', ['short.pth（自動）', 'line.cln']), ('long', ['long.pth（自動）', 'line.cln']), ('away', ['away.pth', 'away.cln'])):
        eq(picked(log_player(e, log + '.bon4')), want, log)
    eq(picked(log_diff(e)), ['short.pth（自動）', 'line.cln'], 'Log Diff')


@test
def 選び直すと次から覚えている(e):
    g = log_player(e); g.select_option('.crsPick select[data-k=pth]', label='long.pth'); g.reload(); g.wait_for_timeout(500)
    g.click('.tools [data-open]'); eq(picked(g)[0], 'long.pth')
    g.goto(e.url + 'day.html'); g.wait_for_timeout(500); g.click('#body [data-open]'); eq(picked(g)[0], 'long.pth', 'Log Diffでも同じ')
    g.select_option('.crsPick select[data-k=pth]', label='short.pth（自動）'); g.reload(); g.wait_for_timeout(500); g.click('#body [data-open]'); eq(picked(g)[0], 'short.pth（自動）')


@test
def 計測線を使わないにできる(e):
    g = log_player(e); g.select_option('.crsPick select[data-k=cln]', ''); assert '仮の位置' in g.inner_text('#msg')


@test
def コース図は重複せず個別に消せる(e):
    g = log_player(e); g.set_input_files('#fCrs', ALL); g.wait_for_timeout(400); assert '（5件）' in g.inner_text('#crsBox summary')
    g.click('#crsBox summary'); b = g.locator('.crsList li', has_text='long.pth').locator('button'); b.click(); b.click(); g.wait_for_timeout(400)
    assert '（4件）' in g.inner_text('#crsBox summary'); g.reload(); g.wait_for_timeout(400); g.click('.tools [data-open]'); assert '（4件）' in g.inner_text('#crsBox summary')


@test
def 違うファイルを知らせる(e):
    g = log_player(e, log=None, files=[]); g.set_input_files('#fCrs', F('short.pth', 'bad.sci', 'old.bon4', 'short.txt')); g.wait_for_timeout(500)
    n = g.inner_text('#crsNote'); assert 'セクター情報として読み取れません' in n and '走行ログです' in n and '.txtですが' in n, n
    g.set_input_files('#fLog', F('line.cln')); g.wait_for_timeout(300); assert '計測線のようです' in g.inner_text('#askLog')


@test
def 以前の形式のコース図を引き継ぐ(e):
    g = e.page('log.html'); g.set_input_files('#fLog', F('old.bon4')); until(g, "document.querySelectorAll('#laps button').length>0")
    g.evaluate("([p,c])=>dbSet('lib',null).then(()=>dbSet('crs',{c:{pth:parsePth(p),pthName:'むかし.pth',cln:parseCln(c)},name:'x.cln'}))", [(D / 'short.pth').read_text(), (D / 'line.cln').read_text()])
    g.reload(); g.wait_for_timeout(500); g.click('.tools [data-open]'); eq(picked(g), ['むかし.pth', 'x.cln']); close_to(laps(g) if g.locator('#laps button').count() else [], TRUE['old'])
    eq(g.evaluate("dbGet('crs')") or None, None, '古い形式は消える')


# ===== 保存 =====
@test
def ログを消してもコース図は残る(e):
    g = log_player(e); g.click('#wipe'); g.wait_for_timeout(300); g.reload(); g.wait_for_timeout(500); eq(g.locator('#laps button').count(), 0)
    g.click('#vph button'); assert '5件を保存済み' in g.inner_text('#crsBox')


NG = "IDBObjectStore.prototype.put=()=>{throw new DOMException('x','QuotaExceededError')}"


@test
def 保存できないときに知らせる(e):
    g = log_player(e, files=[], init=NG); g.wait_for_timeout(300); assert '保存できませんでした' in g.inner_text('#err') and '保存できませんでした' in g.inner_text('#nLog')
    g.set_input_files('#fCrs', ALL); g.wait_for_timeout(500); assert '保存できませんでした' in g.inner_text('#crsNote'); eq(picked(g)[0], 'short.pth（自動）', '保存できなくても使える')
    g = log_diff(e, files=[], init=NG); g.wait_for_timeout(300); assert '保存できませんでした' in g.inner_text('#err') and '保存できていません' in g.inner_text('#sNow')


@test
def 保存できたときは警告を出さない(e):
    g = log_player(e); g.wait_for_timeout(300); eq(g.inner_text('#err'), ''); assert '⚠' not in g.inner_text('#nLog')
    g = log_diff(e); g.wait_for_timeout(300); assert '✓' in g.inner_text('#sNow') and not g.is_visible('#err')
    g.click('#toPast'); g.wait_for_timeout(400); assert 'new.bon4' in g.inner_text('#sPast'); g.reload(); g.wait_for_timeout(500); g.click('#body [data-open]'); assert '✓ new.bon4' in g.inner_text('#sPast')


# ===== Log Player =====
@test
def 停止中は描かない(e):
    g = log_player(e); g.click('#done'); g.wait_for_timeout(500)
    g.evaluate("()=>{window.n=0;const p=CanvasRenderingContext2D.prototype,o=p.clearRect;p.clearRect=function(...a){n++;return o.apply(this,a)}}")
    g.wait_for_timeout(700); eq(g.evaluate('n'), 0, '停止中')
    g.click('#laps button[data-i="2"]'); g.wait_for_timeout(300); assert 0 < g.evaluate('n') <= 6; assert '2周目' in g.inner_text('#lapL')
    g.evaluate('n=0'); g.set_viewport_size({'width': 500, 'height': 800}); g.wait_for_timeout(400); assert g.evaluate('n') > 0, '大きさが変わったら描く'
    g.evaluate('n=0'); g.click('#play'); g.wait_for_timeout(700); assert g.evaluate('n') > 20, '再生中は描く'


@test
def 同期と共有(e):
    g = log_player(e); g.fill('#url', 'https://youtu.be/abcdefghijk'); g.click('#done'); g.wait_for_timeout(700)
    for _ in range(12): g.click('[data-n="1"]')
    g.click('#syncGo'); g.click('#share'); u = g.input_value('#shText'); g.click('#shClose')
    h = e.page(u[len(e.url):]); assert h.is_visible('#dlg'); eq(h.locator('#needList .ng').count(), 3)
    h.set_input_files('#fCrs', ALL); h.wait_for_timeout(500); h.set_input_files('#fLog', F('old.bon4')); h.wait_for_timeout(600)
    eq(h.locator('#needList .ok').count(), 3); h.click('#done'); h.wait_for_timeout(500); assert not h.is_visible('#sync')
    h.click('#laps button[data-i="3"]'); h.wait_for_timeout(900)
    t = float(h.frame_locator('#vid iframe').locator('#o').inner_text()); assert abs(t - (12 + sum(TRUE['old'][:2]))) < .1, t
    # 共有で指定されたコース図は、自分の選択より優先される
    k = log_player(e); k.select_option('.crsPick select[data-k=pth]', label='long.pth'); k.fill('#url', u); k.click('#done'); k.wait_for_timeout(700)
    if not k.is_visible('#dlg'): k.click('.tools [data-open]')
    assert picked(k)[0].startswith('short.pth'), picked(k)


# ===== Log Diff =====
@test
def コーナーの差の合計がタイム差になる(e):
    g = log_diff(e); g.click('#done'); s = lambda q: [float(t.replace('−', '-').replace('+', '')) for t in g.locator(q).all_inner_texts()]
    total = s('#sum')[0]; assert abs(total - (min(TRUE['new']) - min(TRUE['old']))) < .03, total
    d = s('.hd .d'); assert len(d) >= 4 and abs(sum(d) - total) < .04, d
    for i in range(len(d)):  # コーナーの端までなぞると、一覧と同じ差になる
        h = g.locator('.hd').nth(i); h.click(); g.wait_for_timeout(500); c = g.locator('.more > canvas'); q = c.bounding_box()
        g.mouse.move(q['x'] + 60, q['y'] + 50); g.mouse.down(); g.mouse.move(q['x'] + q['width'], q['y'] + 50, steps=4); g.mouse.up(); g.wait_for_timeout(100)
        x = g.inner_text('.more .cur').replace('−', '-').replace('\n', ' '); assert f'差 {d[i]:+.2f}秒' in x or abs(d[i]) < .005, (x, d[i]); h.click()
    eq(g.evaluate('document.documentElement.scrollWidth-innerWidth'), 0, '横はみ出し')


@test
def LogDiffは横画面で一覧と図が左右に並ぶ(e):
    g = log_diff(e, w=834, h=1100); g.click('#done'); r = lambda q: g.locator(q).first.bounding_box()
    for w, h in ((1080, 718), (1194, 744), (1366, 934)):
        g.set_viewport_size({'width': w, 'height': h}); g.evaluate('scrollTo(0,0)'); g.wait_for_timeout(400); m, l, c = r('#map'), r('#list'), r('#sp')
        assert m['x'] + m['width'] <= l['x'] and m['width'] > w * .5 and c['y'] + c['height'] <= h, (m, l, c)
        eq(g.evaluate("(()=>{const c=document.querySelector('#mc');return Math.abs(c.width/c.height-c.clientWidth/c.clientHeight)<.02})()"), True, '回したあとに図がつぶれない')
    g.set_viewport_size({'width': 1080, 'height': 718}); h = g.locator('.hd').nth(3); h.click(); g.wait_for_timeout(900); assert 0 <= h.bounding_box()['y'] < 60, '開いたコーナーが上に来る'; assert abs(r('#map')['y'] - m['y']) < 2, '図は動かない'


# ===== RaceChrono =====
@test
def RaceChronoの時刻を自動で合わせる(e):
    for f in ('new.rcz', 'new.csv'):
        g = log_player(e, 'new.bon4'); assert not g.is_visible('.ms'); g.set_input_files('#fLog', F(f)); g.wait_for_timeout(1200)
        off = float(re.search(r'ずれ \+([\d.]+)秒', g.inner_text('#nLog'))[1]); assert abs(off - .5) <= .06, (f, off)
        close_to(laps(g), [round(t, 2) for t in TRUE['new']]); g.click('#done'); g.click('#laps button[data-i="2"]'); g.click('[data-s="5"]'); g.wait_for_timeout(300)
        v, r = int(g.inner_text('#spd')), int(g.inner_text('#rpm').replace(',', '')); assert abs(r - fake.rpm(v / 3.6)) < 900, (v, r)
        g.click('[data-mt=thr]'); g.reload(); g.wait_for_timeout(700); eq(g.get_attribute('[data-mt=thr]', 'aria-pressed'), 'true', '開き直しても残る')


@test
def bon4とRaceChronoは順番を問わず組になる(e):
    for fs in ([['new.rcz'], ['new.bon4']], [['new.bon4', 'new.rcz']]):
        g = log_player(e, log=None)
        for f in fs: g.set_input_files('#fLog', F(*f)); g.wait_for_timeout(1000)
        assert 'new.bon4' in g.inner_text('#nLog') and '＋ new.rcz' in g.inner_text('#nLog'), g.inner_text('#nLog')
    g.set_input_files('#fLog', F('old.bon4')); g.wait_for_timeout(600); assert 'rcz' not in g.inner_text('#nLog'), '別の走行のデータは外れる'


@test
def RaceChronoだけでも使える(e):
    g = log_player(e, 'new.rcz'); assert '誤差があります' in g.inner_text('#nLog'); close_to(laps(g), TRUE['new'], .5)


@test
def RaceChronoの外付けGPSだけで正確に測れる(e):
    g = log_player(e, 'gps20.rcz'); assert '20Hz' in g.inner_text('#nLog') and '誤差があります' not in g.inner_text('#nLog'); close_to(laps(g), [round(t, 2) for t in TRUE['new']], .06); assert g.is_visible('.ms') or g.locator('.ms [data-mt=rpm]').count()


@test
def アクセルと回転数を比べる(e):
    g = log_diff(e); assert not g.is_visible('#spd .ms'); g.set_input_files('#fNow', F('new.rcz')); g.wait_for_timeout(900); g.set_input_files('#fPast', F('old.rcz')); g.wait_for_timeout(900)
    assert '＋ new.rcz' in g.inner_text('#sNow') and '＋ old.rcz' in g.inner_text('#sPast'); g.click('#done')
    g.locator('.hd').first.click(); g.wait_for_timeout(500); a = lambda k: g.get_attribute(f'.more [data-a={k}]', 'aria-pressed')
    eq((a('m'), a('t')), ('false', 'true')); g.click('.more [data-mt=rpm]'); g.wait_for_timeout(200); eq((a('m'), a('t')), ('false', 'true'), '値を切り替えても、そろえ方は変わらない')
    q = g.locator('.more > canvas').bounding_box(); g.mouse.move(q['x'] + 90, q['y'] + 50); g.mouse.down(); g.mouse.move(q['x'] + 160, q['y'] + 50); g.mouse.up(); g.wait_for_timeout(200)
    assert re.search(r'\d,\d{3}\s+\d,\d{3}', g.inner_text('.more .cur')), g.inner_text('.more .cur'); assert '回転数' in g.inner_text('.more .small')
    g.reload(); g.wait_for_timeout(800); eq(g.get_attribute('#spd [data-mt=rpm]', 'aria-pressed'), 'true')


@test
def アクセルと回転数のコメントが出る(e):
    g = log_diff(e); g.set_input_files('#fNow', F('new.rcz')); g.wait_for_timeout(900); eq(g.locator('.ped').count(), 0, '片方だけなら出ない'); assert '両方の周に' in g.text_content('#note')
    g.click('#done'); g.click('#mode [data-m=now]'); g.click('#pkB'); g.locator('#plL button:not(.bs)').nth(1).click(); g.wait_for_timeout(400)  # 一番遅い1周目
    t = ' '.join(g.locator('.ped').all_inner_texts()); assert re.search(r'回転数が低い（[\d,]+→[\d,]+）', t), t; assert '両方の周に' not in g.text_content('#note')


@test
def Claudeに相談する文を作る(e):
    g = log_diff(e); g.set_input_files('#fNow', F('new.rcz')); g.wait_for_timeout(900); g.click('#done'); d = {x.split('\n')[0]: x.split('\n')[1].replace('−', '-') for x in g.locator('.hd').all_inner_texts()}
    g.click('#tellB'); g.fill('#tellQ', 'テストの質問'); t = g.input_value('#tellT'); assert 'テストの質問' in t and 'short' in t and 'アクセル' in t, t[:400]
    for k, v in d.items(): m = re.search('【' + k + r'】.*?秒（([-+][\d.]+)）', t); assert abs(float(m[1]) - float(v)) < .011, (k, v, m[1])
    assert not re.search(r'NaN|undefined|null|Infinity', t) and '150.0' not in t and '10.00' not in re.sub(r'\d{3}', '', t[:200]), '座標や壊れた値が入らない'; assert 1500 < len(t) < 12000, len(t)
    g.click('#tellX'); g.click('#pkB'); g.locator('#plL button:not(.bs)').first.click(); g.click('#tellB'); assert 'この周：' in g.input_value('#tellT') and '→' not in g.input_value('#tellT').split('# コーナー')[1].split('# データ')[0], '1周だけでも作れる'


@test
def bnx4から走行を選ぶ(e):
    g = log_player(e, log=None); g.set_input_files('#fLog', F('pc.bnx4')); until(g, "document.querySelectorAll('#runDlg button').length===3")
    g.click('#runDlg >> text=やめる'); g.wait_for_timeout(200); eq(g.locator('#runDlg').count(), 0); eq(g.locator('#laps button').count(), 0)
    for i, k in ((0, 'new'), (1, 'old')):  # 新しい順に並ぶ
        g.set_input_files('#fLog', F('pc.bnx4')); g.locator('#runDlg div button').nth(i).click(); until(g, f"document.querySelectorAll('#laps button').length==={len(TRUE[k])}"); close_to(laps(g), [round(t, 2) for t in TRUE[k]], .06)
    g.reload(); until(g, f"document.querySelectorAll('#laps button').length==={len(TRUE['old'])}")
    g = log_player(e, log=None); g.set_input_files('#fLog', F('pc.bnx4', 'new.rcz')); until(g, f"document.querySelectorAll('#laps button').length==={len(TRUE['new'])}"); assert 'new.rcz' in g.inner_text('#nLog') and '補正' in g.inner_text('#nLog')
    g = log_diff(e, past=None, now=None)
    for f, i, s in (('#fPast', 1, '#sPast'), ('#fNow', 0, '#sNow')): g.set_input_files(f, F('pc.bnx4')); g.locator('#runDlg div button').nth(i).click(); until(g, f"document.querySelector('{s}').textContent.includes('pc.bnx4')")
    until(g, "document.querySelector('#sNow').textContent.includes('ベスト')")


@test
def ギアを推定する(e):
    for f in (['new.bon4', 'new.rcz'], ['new.bon4', 'new.csv'], ['gps20.rcz']):
        g = log_player(e, log=None); g.set_input_files('#fLog', F(*f)); until(g, "document.querySelectorAll('#laps button').length>0"); g.wait_for_timeout(300); g.click('#done'); ok = n = 0
        for i in range(1, 25):  # シフトの前後を除いて、車速から決まる本当のギアと一致する
            g.evaluate("t=>{const s=document.querySelector('#seek');s.value=t;s.oninput({target:s})}", 25 + i * 6); g.wait_for_timeout(40); v = int(g.inner_text('#spd')); x = g.inner_text('#gear')
            if v < 25 or min(abs(v - 60), abs(v - 90)) < 9: continue
            n += 1; ok += x == ('2速' if v < 60 else '3速' if v < 90 else '4速')
        assert n >= 8 and ok >= n * .8, (f, ok, n)
    g = log_diff(e, now='new.bon4'); g.set_input_files('#fNow', F('new.rcz')); g.wait_for_timeout(900); g.click('#done'); g.click('#tellB'); t = g.input_value('#tellT'); assert '# シフトの位置' in t and re.search(r'mで[234]速', t) and '比ギア' in t


@test
def 走行直後のまとめが開く(e):
    g = garage(e, 'new.bon4', n=1); g.evaluate("garage.list().then(l=>garage.setCar([l[0].id],'S2000'))"); g.wait_for_timeout(300)
    g.goto(e.url + 'day.html'); g.wait_for_timeout(400); g.click('#empty button'); g.set_input_files('#fNow', F('old.bon4')); g.wait_for_timeout(900); eq(g.locator('#dig').count(), 0, '読み込みの画面を閉じるまでは出さない'); g.click('#done'); g.wait_for_timeout(1200)
    T = sorted(TRUE['old']); f = [t for t in T if t <= T[0] * 1.04]; t = g.inner_text('#dig'); assert f'{T[0]:.2f}' in t and f'速い{len(f)}周' in t, t; assert '自己ベスト' in g.inner_text('#digPb') and f"{min(TRUE['new']):.2f}" in g.inner_text('#digPb'), g.inner_text('#digPb')
    d = g.evaluate("dbGet('dayNow').then(r=>{const l=openRec(r).log,o=build(l,courses.resolve(l).crs),d=digest(o,corners(o));return {th:d.theory,best:o.best.T,avg:d.avg,g:d.rows.map(r=>r.gain),sum:d.rows.reduce((s,r)=>s+r.avg,0),sd:d.rows.every(r=>r.sd>=0)}})")
    assert d['th'] <= d['best'] and min(d['g']) >= 0 and d['sd'] and abs(d['sum'] - d['avg']) < .02, d
    g.select_option('#dig select', 'S2000'); g.wait_for_timeout(400); assert '車を選ぶと' not in g.inner_text('#digPb')
    n = g.locator('#dig .dgR').first.inner_text().split('\n')[0]; g.locator('#dig .dgR').first.click(); g.wait_for_timeout(500); eq(g.locator('#dig').count(), 0); assert n in g.inner_text('.item.on .hd') and '★' in g.inner_text('#pkA') and '2nd' in g.inner_text('#pkB'), 'ベストの周がそのコーナーでも最速なら、2番目に速い周と比べる'
    g.click('#digB'); g.wait_for_selector('#digMemo', state='visible'); g.uncheck('#dig input[type=checkbox]'); g.click('#digX'); g.click('#body [data-open]'); g.set_input_files('#fNow', F('old.bon4')); g.wait_for_timeout(700); g.click('#done'); g.wait_for_timeout(300); eq(g.locator('#dig').count(), 0, '自動で開くのを止められる')
    # Log Garage からも開け、コーナーを押すと Log Diff に移る
    g.goto(e.url + 'garage.html'); g.wait_for_timeout(700); g.locator('.run', has_text='2030/4/1').click(); g.click('#runB [aria-label="まとめ 開く"]'); g.wait_for_timeout(700); assert f"{min(TRUE['old']):.2f}" in g.inner_text('#dig'); n = g.locator('#dig .dgR').first.inner_text().split('\n')[0]; g.locator('#dig .dgR').first.click(); g.wait_for_timeout(1000); assert g.url.endswith('day.html') and n in g.inner_text('.item.on .hd')


@test
def ブレーキ開始位置と速さの関係を見る(e):
    g = e.page('day.html'); r = g.evaluate("""()=>{const mk=L=>L.map(([m,t],i)=>({q:{n:i+1},p:{brk:m,t,low:{v:60-t,m:120}}})),o=b=>b&&[b.rel,b.out,b.G&&b.G.map(q=>q.L.length)],N=[...Array(16).keys()],nz=i=>(i*7%5)*.02;
      return {early:o(brakeOf(mk(N.map(i=>[100+i,8+i*.03+nz(i)])))),late:o(brakeOf(mk(N.map(i=>[100+i,9-i*.03+nz(i)])))),none:o(brakeOf(mk(N.map(i=>[100+i,8+(i*7%16)*.03])))),
        one:o(brakeOf(mk([...N.map(i=>[100+i%4,8+(i*7%16)*.01]),[101,12]]))),out:o(brakeOf(mk([...N.map(i=>[100+i%4,8+(i*7%16)*.01]),[160,9]]))),same:o(brakeOf(mk(N.map(i=>[100,8+i*.01])))),few:o(brakeOf(mk([[100,8],[103,8.1],[106,8.2],[109,8.3],[112,8.4],[115,8.5]]))),nil:brakeOf(mk(N.map(i=>[i<9?null:100,8])))}}""")
    eq(r, {'early': ['early', 0, [8, 8]], 'late': ['late', 0, [8, 8]], 'none': [None, 0, [8, 8]], 'one': [None, 0, [9, 8]], 'out': [None, 1, [8, 8]], 'same': [None, 0, None], 'few': [None, 0, [3, 3]], 'nil': None})


@test
def まとめにブレーキ開始位置が出る(e):
    p = D / 'many.bon4'; p.write_bytes(fake.bon4(fake.SHORT, [9 + i * .1 for i in (5, 0, 8, 3, 9, 1, 7, 2, 6, 4, 5)], (2030, 5, 1, 1))[0]); g = garage(e, n=0); g.set_input_files('#fAny', str(p)); until(g, "document.querySelectorAll('.run').length===1"); g.locator('.run').first.click(); g.click('#runB [aria-label="まとめ 開く"]'); g.wait_for_selector('#digBk'); g.wait_for_timeout(300)
    b = g.locator('#digBk .bkR > button').first; assert '手前' in b.inner_text() and '奥' in b.inner_text(); n = b.inner_text().split('\n')[0]; eq(b.get_attribute('aria-expanded'), 'false'); b.click(); eq(b.get_attribute('aria-expanded'), 'true')
    c = g.locator('#digBk .bkD button', has_text='比べる').first; t = [int(x) for x in re.findall(r'(\d+)周目', c.inner_text())]; c.click(); g.wait_for_timeout(1000); assert g.url.endswith('day.html') and n in g.inner_text('.item.on .hd'); assert f'{t[0]}周' in g.inner_text('#pkA') and f'{t[1]}周' in g.inner_text('#pkB'), t


@test
def 目標を決めると次の走行で結果が出る(e):
    dig = lambda g, d: (g.locator('.run', has_text=d).click(), g.click('#runB [aria-label="まとめ 開く"]'), g.wait_for_selector('#digMemo', state='visible'), g.wait_for_timeout(300))
    g = garage(e, 'old.bon4', 'new.bon4', n=2); dig(g, '2030/4/1'); assert not g.is_visible('#digGoal'), '目標がないうちは結果を出さない'
    b = g.locator('#dig ol button').first; b.click(); eq(b.inner_text(), '✓ 目標'); n = b.get_attribute('aria-label').replace('を目標にする', ''); assert not g.is_visible('#digGoal'), 'もとの走行では判定しない'; g.click('#digX'); g.wait_for_timeout(300)
    eq(g.locator('.goalC').count(), 1); assert n in g.inner_text('.goalC'); dig(g, '2030/5/1'); t = g.inner_text('#digGoal'); assert '1つ中0つ達成' in t and n in t and 'あと' in t, t; g.click('#digX'); g.wait_for_timeout(200)
    # あとから名前を付けても同じ目標として扱い、伸びしろの棒の始まりもそろう
    c = g.evaluate("goalAll()[0].items[0].c"); g.evaluate("c=>localStorage.setItem('corners',JSON.stringify([{lo:c[0],la:c[1],n:'とても長い名前のコーナー'}]))", c); g.reload(); g.wait_for_timeout(700); assert 'とても長い' in g.inner_text('.goalC')
    dig(g, '2030/4/1'); b = g.locator('#dig ol button').first; eq(b.inner_text(), '✓ 目標'); assert 'とても長い' in b.get_attribute('aria-label'); b.click(); eq(b.inner_text(), '目標にする'); b.click(); eq(g.evaluate("goalAll()[0].items.length"), 1)
    x = g.evaluate("[...document.querySelectorAll('.dgR i')].map(i=>[Math.round(i.getBoundingClientRect().x),Math.round(i.parentNode.getBoundingClientRect().width)])"); assert len(x) > 2 and all(q == x[0] for q in x) and x[0][1] > 60, x
    g.click('#digX'); g.evaluate("localStorage.removeItem('corners')"); g.reload(); g.wait_for_timeout(700)
    # 数字を下げると、できた周が増えて達成になる
    g.click('.goalC'); m = g.locator('#goalD [aria-label$="−1km/h"]')
    if m.count():
        [m.click() for _ in range(12)]; g.click('#goalX'); dig(g, '2030/5/1'); t = g.inner_text('#digGoal'); assert '1つ中1つ達成' in t and '2周のうち2周でできた' in t, t; g.click('#digX')
    else: g.click('#goalX')
    # Log Diff でも走る前に見られる。車を付けても目標は残り、書き出しにも入る
    g.goto(e.url + 'day.html'); g.wait_for_timeout(500); assert n in g.inner_text('#goal0'); g.click('#empty button'); g.set_input_files('#fPast', F('old.bon4')); g.wait_for_timeout(900); g.click('#done'); assert n in g.inner_text('#goal1')
    g.goto(e.url + 'garage.html'); g.wait_for_timeout(600); g.click('#exp'); g.wait_for_selector('#outF', state='visible')
    with g.expect_download() as d: g.click('#outF')
    p = D / 'goal.garage'; d.value.save_as(p); h = e.page('garage.html'); h.set_input_files('#fAny', str(p)); until(h, "/2本を追加/.test(document.querySelector('#msg').textContent)", ms=20000); h.wait_for_timeout(300); assert n in h.inner_text('.goalC'); h.click('.goalC'); h.click('#goalD [aria-label$="目標を外す"]'); h.wait_for_timeout(300); eq(h.locator('.goalC').count(), 0)


@test
def 空気圧のメモと天気が残る(e):
    g = garage(e, 'old.bon4', n=1); until(g, "/℃/.test(document.querySelector('.run').textContent)"); assert 'くもり' in g.inner_text('.run'), g.inner_text('.run')
    q = e.wx[-1]; assert 'latitude=' in q and len(q.split('latitude=')[1].split('&')[0].split('.')[1]) <= 2, '位置は約1kmに丸めて送る'; n = len(e.wx); g.reload(); g.wait_for_timeout(700); eq(len(e.wx), n, '一度調べたら、もう調べない')
    g.click('.run'); g.fill('[aria-label="空気圧 前"]', '180'); g.fill('[aria-label="空気圧 後"]', '190'); eq(g.locator('[aria-label="減衰 前"] option').count(), 22, '未入力と、0〜20段戻し'); g.select_option('[aria-label="減衰 前"]', '0'); g.select_option('[aria-label="減衰 後"]', '12'); g.wait_for_timeout(300); g.click('#runX'); g.wait_for_timeout(400); t = g.inner_text('.run'); assert '空気圧 180/190' in t and '減衰 0/12段戻し' in t, t
    # 当日：まとめからも入れられ、前回と同じ値をひと押しで入れられる
    g.goto(e.url + 'day.html'); g.wait_for_timeout(300); g.click('#empty button'); g.set_input_files('#fNow', F('new.bon4')); g.wait_for_timeout(700); g.click('#done'); g.wait_for_selector('#digMemo', state='visible'); until(g, "/℃/.test(document.querySelector('#digWx').textContent)"); g.click('#digMemo >> text=前回と同じ'); g.wait_for_timeout(400); eq([g.input_value(f'#digMemo [aria-label="{n}"]') for n in ('空気圧 後', '減衰 前', '減衰 後')], ['190', '0', '12'])
    g.goto(e.url + 'garage.html'); g.wait_for_timeout(700); eq(g.locator('.run', has_text='空気圧 180/190').count(), 2)
    # 通信できなくても、ほかは動く
    e.net = False; g = garage(e, 'new.bon4', n=1); g.wait_for_timeout(500); g.click('.run'); assert '自動で入ります' in g.inner_text('#F')


@test
def トップページにコースごとのまとめが出る(e):
    g = e.page(''); assert g.is_visible('#none'); [g.goto(e.url) or g.click(f'#go a[href="{p}"]') or g.wait_for_url('**/' + p) for p in ('garage.html', 'day.html', 'log.html', 'dual.html', 'diff.html')]
    g = garage(e, 'old.bon4', 'long.bon4', n=2); g.evaluate("garage.list().then(l=>garage.setCar([l[0].id],'S2000'))"); g.wait_for_timeout(300)
    g.goto(e.url); g.wait_for_timeout(500); eq([g.locator('.crs').count(), g.locator('.crs.on').count()], [2, 0], 'はじめは全部閉じている'); c = g.locator('.crs', has_text='S2000'); t = c.inner_text(); assert '49.08' in t and '前回' in t and 'いつも差が出る所' not in t, t
    c.locator('.ch').click(); until(g, "document.querySelector('.crs.on')&&!/調べています/.test(document.querySelector('#list').textContent)"); t = c.inner_text(); assert '49.08' in t and '自己ベスト' in t and 'いつも差が出る所' in t and '前回の走行' in t, t
    eq(g.evaluate("garage.list().then(l=>l.filter(m=>m.dg).length)"), 1, '開いたコースだけ集計し、残して使い回す')
    c.locator('text=前回のまとめ').click(); g.wait_for_selector('#dig'); g.locator('#dig ol button').first.click(); g.click('#digX'); g.wait_for_timeout(400); eq(g.locator('.goalC').count(), 1, 'まとめで決めた目標が、すぐに出る')
    assert '目標1つ' in c.inner_text(); g.reload(); g.wait_for_timeout(700); eq(g.locator('.crs.on').count(), 1, '広げたコースを覚えている'); g.locator('.crs:not(.on) .ch').click(); g.wait_for_timeout(400); eq(g.locator('.crs.on').count(), 1, '1つずつ広がる'); g.locator('.crs.on .ch').click(); g.wait_for_timeout(300); eq(g.locator('.crs.on').count(), 0); g.locator('.crs').nth(1).locator('.ch').click(); g.wait_for_timeout(400)
    k = g.locator('.crs').nth(1).inner_text().split('\n')[0]; g.locator('.crs').nth(1).locator('text=走行の一覧').click(); g.wait_for_timeout(700); assert g.url.endswith('garage.html') and k in g.inner_text('#list')
    g.goto(e.url); g.click('#go .pri'); g.wait_for_timeout(600); assert g.is_visible('#dlg'); eq(g.url, e.url + 'day.html')


@test
def 何回も出るコーナーだけを集める(e):
    g = e.page(''); r = g.evaluate("""()=>{const q=(i,g,r)=>({i,c:[140+i*.001,36],g,r,t:['する'+g,'いま']}),m=a=>({dg:{s:'',rows:a}});
      const s=dgSum([m([q(0,.3,1),q(1,.2,2),q(2,.01,3)]),m([q(0,.2,1),q(3,.2,2),q(1,.1,3)]),m([q(0,.4,1),q(3,.1,2),q(2,.02,3),q(1,.01,4)]),m([])]);return [s.n,s.top.map(p=>[p.i,+p.g.toFixed(2),p.hit,p.t[0]])]}""")
    eq(r, [3, [[0, .3, 3, 'する0.3'], [3, .15, 2, 'する0.2'], [1, .1, 2, 'する0.2']]], '半分より多く出たコーナーだけ、効果の大きい順。小さな差は数えない')


@test
def まとめから開いた走行がLogDiffに出る(e):
    # 前に見ていた「過去」が、別のコースでも、同じ走行でも、開いた走行のほうを出す
    for past in ('away.bon4', 'long.bon4', 'old.bon4', 'new.bon4', None):
        g = garage(e, 'old.bon4', n=1); g.goto(e.url + 'day.html'); g.wait_for_timeout(300)
        if past: g.click('#empty button'); g.set_input_files('#fPast', F(past)); g.wait_for_timeout(900); g.click('#done'); g.wait_for_timeout(200)
        g.goto(e.url + 'garage.html'); g.wait_for_timeout(800); g.locator('.run', has_text='2030/4/1').click(); g.click('#runB [aria-label="まとめ 開く"]'); g.wait_for_timeout(700); r = g.locator('#dig .dgR').first; n = r.inner_text().split('\n')[0]; r.click(); g.wait_for_timeout(1200)
        t = g.inner_text('#pkA') + g.inner_text('#pkB'); assert t.count('今日') == 2 and '49.08' in t and n in g.inner_text('.item.on .hd'), (past, t)
        if past == 'away.bon4': assert 'コースが違う' in g.inner_text('#note')
    # 「過去に入れる」で開いたときは、過去のほうを出す
    g = garage(e, 'away.bon4', n=1); g.goto(e.url + 'day.html'); g.wait_for_timeout(300); g.click('#empty button'); g.set_input_files('#fNow', F('new.bon4')); g.wait_for_timeout(900)
    g.goto(e.url + 'garage.html'); g.wait_for_timeout(800); g.locator('.run', has_text='49.0').click(); g.click('#runB [aria-label="Log Diff 過去に入れる"]'); g.wait_for_timeout(1000); assert '過去' in g.inner_text('#pkA') and '49.0' in g.inner_text('#pkA'), g.inner_text('#pkA')


# ===== Diff Player =====
def drift(g): return [g.frame_locator(f'#pl{k} iframe').locator('#o').evaluate('()=>{tick();return t}') for k in 'AB']


def two(e):
    g = e.page('diff.html', w=1200, h=900)
    for k, v in (('A', 'SLOW_______'), ('B', 'FAST_______')): g.fill('#url' + k, f'https://youtu.be/{v}?t={10 if k == "A" else 40}'); g.click('#load' + k)
    g.wait_for_timeout(900); return g


READ = "()=>['A','B'].map(k=>document.querySelector('#time'+k).textContent)"


@test
def 止めてから再生しても時刻が飛ばない(e):
    g = two(e); g.click('#bothPlay'); g.wait_for_timeout(2000); g.click('#bothPause'); g.wait_for_timeout(2500); x = drift(g)[0]; g.click('#ppA'); g.wait_for_timeout(1000)
    m = re.match(r'(\d+):([\d.]+)', g.evaluate(READ)[0]); assert abs(int(m[1]) * 60 + float(m[2]) - x) < .5, (x, m[0])


@test
def 遅れて届く時刻を補正する(e):
    g = e.page('diff.html', w=1200, h=900); g.fill('#urlA', 'https://youtu.be/LATE_______?t=10'); g.click('#loadA'); g.wait_for_timeout(900); g.click('#ppA'); g.wait_for_timeout(2500)
    shown = "()=>{const m=document.querySelector('#timeA').textContent.match(/(\\d+):([\\d.]+)/);return +m[1]*60+ +m[2]}"
    d = [g.evaluate(shown) - g.frame_locator('#plA iframe').locator('#o').evaluate('()=>{tick();return t}') for _ in range(5)]
    assert all(abs(x) < .25 for x in d), d


@test
def 基準点を選ぶと同じ差から始まる(e):
    g = two(e); g.click('#addA'); g.click('#addB'); g.click('#listA .go'); g.wait_for_timeout(500); g.click('#bothPlay'); g.wait_for_timeout(300); g.click('#bothPause'); g.wait_for_timeout(700)
    g.click('#resync'); g.wait_for_timeout(700); a, b = drift(g); assert abs(b - a - 30) < .3, (a, b)


@test
def Diffは同じ動画の周どうしを比べられる(e):
    g = e.page('diff.html', w=1200, h=900); g.fill('#urlA', 'https://youtu.be/abcdefghijk?t=10'); g.click('#loadA'); g.wait_for_timeout(700); g.click('#sameB'); g.wait_for_timeout(700)
    n = lambda k: g.locator(f'#list{k} li').count(); g.click('#addA'); eq((n('A'), n('B')), (1, 1), 'Aで記録するとBにも出る')
    for _ in range(3): g.click('[data-k=B][data-d="1"]')
    g.wait_for_timeout(600); g.click('#addB'); eq((n('A'), n('B')), (2, 2), 'Bで記録してもAの分は消えない')
    g.locator('#listA .go').nth(0).click(); g.locator('#listB .go').nth(1).click(); g.wait_for_timeout(700); a, b = drift(g); assert abs(b - a - 3) < .05, (a, b)
    g.click('#bothPlay'); g.wait_for_timeout(1500); a, b = drift(g); assert a > 10.8 and abs(b - a - 3) < .3, (a, b); g.click('#bothPause')
    g.reload(); g.wait_for_timeout(900); eq((n('A'), n('B')), (2, 2)); g.click('#compactOn'); eq([g.locator(f'#sel{k} option').count() for k in 'AB'], [3, 3]); g.select_option('#selB', '0'); eq([g.input_value('#sel' + k) for k in 'AB'], ['', '0'], '同じ動画では連動しない')
    g.locator('#compactOff').click(); g.locator('#listA .del').nth(0).click(); eq((n('A'), n('B')), (1, 1), '消すのも共通')


@test
def ログと同期した動画は計測線が基準点になる(e):
    g = dual(e); g.evaluate("()=>{LS.set('marks_abcdefghijk','[5,30]')}"); g.goto(e.url + 'diff.html'); g.click('#compactOff') if g.is_visible('#compactOff') else None
    for k, u in (('A', 'abcdefghijk'), ('B', 'ABCDEFGHIJK')): g.fill('#url' + k, 'https://youtu.be/' + u); g.click('#load' + k)
    until(g, "document.querySelectorAll('#listB li').length>2"); g.wait_for_timeout(600); t = lambda k: g.frame_locator(f'#pl{k} iframe').locator('#o').evaluate('()=>{tick();return t}'); own = lambda: g.evaluate("LS.get('marks_abcdefghijk')")
    for k, n, o in (('A', 'old', 100), ('B', 'new', 200)):
        L = g.locator(f'#list{k} .go'); eq(L.count(), len(TRUE[n]) + 1); eq(g.locator(f'#list{k} .del').count(), 0); assert not g.is_visible('#add' + k) and not g.is_visible('#tbl' + k) and g.is_visible('#logN' + k)
        L.nth(2).click(); g.wait_for_timeout(500); assert abs(t(k) - o - sum(TRUE[n][:2])) < .1, (k, t(k)); assert '★' in L.nth(TRUE[n].index(min(TRUE[n]))).inner_text()
    eq([g.input_value('#sel' + k) for k in 'AB'], ['2', '2'], '連動する'); assert not g.is_visible('#swpB'), '手で付けた分がなければ、切り替えは出さない'
    # 手で付けた分は消えず、切り替えられる
    eq(own(), '[5,30]'); g.click('#swpA'); eq(g.locator('#listA li').count(), 2); assert g.is_visible('#addA') and g.locator('#listA .del').count() == 2; g.reload(); g.wait_for_timeout(1200); eq(g.locator('#listA li').count(), 2, '選んだほうを覚えている'); g.click('#swpA'); eq(g.locator('#listA li').count(), len(TRUE['old']) + 1); eq(own(), '[5,30]')
    # 共有リンクには、ログから出した基準点が入る
    g.click('#shareOpen'); eq(g.evaluate("JSON.parse(b64d(document.querySelector('#expText').value.split('#s=')[1])).B.m.length"), len(TRUE['new']) + 1); g.click('#shareClose')
    # 動画に写っていない周は出さず、番号は周の番号のまま
    g.evaluate("()=>{const k=Object.keys(localStorage).find(k=>k.startsWith('sync_ABCDEFGHIJK'));LS.set(k,-%f)}" % (TRUE['new'][0] + 2)); g.reload(); g.wait_for_timeout(1300); assert g.locator('#listB .go').first.inner_text().startswith('L3'), g.locator('#listB .go').first.inner_text(); g.locator('#listB .go').first.click(); eq(g.input_value('#selA'), '2', '連動は、同じ番号の周へ')


@test
def ラップ表から基準点を作る(e):
    T = [80.5, 71.25, 66.125, 63.5, 60.25]; f = lambda t: f'{int(t // 60)}:{t % 60:06.3f}'; s = ''.join(f'{i + 1}\t{f(t)}\n' for i, t in enumerate(T))
    g = two(e); M = lambda k='A': g.evaluate("k=>JSON.parse(LS.get('marks_'+(k==='A'?'SLOW_______':'FAST_______'))||'[]')", k); at = drift(g)[0]
    g.click('#tblA'); assert not g.is_visible('#tblOk'); g.fill('#tblT', s); assert '5周' in g.inner_text('#tblS') and '5周目の 1:00.25' in g.inner_text('#tblS'); eq(g.input_value('#tblL'), '2')
    g.select_option('#tblL', '1'); g.click('#tblOk'); m = M(); eq(len(m), 6); assert abs(m[0] - at) < .1, (m[0], at); close_to([b - a for a, b in zip(m, m[1:])], T, .0021); assert '★' in g.locator('#listA li').nth(4).inner_text() and '1:00.25' in g.locator('#listA li').nth(4).inner_text()
    # 動画が3周目の途中から始まるとき：写っていない周は作らない
    g.click('#tblB'); g.fill('#tblT', s); g.select_option('#tblL', '4'); g.click('#tblOk'); eq(len(M('B')), 3); assert 'L1が4周目' in g.inner_text('#info')
    g.click('#tblA'); eq(g.input_value('#tblT'), s, '前に貼った表が残る'); assert '6個' in g.inner_text('#tblW')
    for t, w in ((s.replace('3\t1:06.125\n', ''), '3周目がありません'), (s + s, '1台分だけ'), ('あいう', '見つかりません')): g.fill('#tblT', t); assert w in g.inner_text('#tblS') and not g.is_visible('#tblOk'), t
    for t in (s.replace('\t', '\n'), '\n'.join(map(f, T)), s.replace('\t', ' ').replace('\n', ' +0.512\n')): g.fill('#tblT', t); assert '5周を' in g.inner_text('#tblS'), t


@test
def 基準点をAとBで別々に選んで頭出しできる(e):
    g = two(e); g.evaluate("()=>{LS.set('marks_SLOW_______','[5,25,44]');LS.set('marks_FAST_______','[12,33,52.5]')}"); [g.click('#load' + k) for k in 'AB']; g.wait_for_timeout(700); g.click('#compactOn')
    sel = lambda: [g.input_value('#sel' + k) for k in 'AB']; at = lambda *t: (g.wait_for_timeout(500), close_to(drift(g), t, .1)); assert g.is_disabled('#cueA') and g.is_visible('#link')
    g.select_option('#selA', '1'); at(25, 33); eq(sel(), ['1', '1'], '連動'); g.uncheck('#link'); g.select_option('#selB', '0'); at(25, 12); eq(sel(), ['1', '0'], '別々に選べる')
    g.click('#bothPlay'); g.wait_for_timeout(1800); g.click('#bothPause'); g.wait_for_timeout(400); g.click('#cueA'); g.wait_for_timeout(500); a, b = drift(g); assert abs(a - 25) < .1 and b > 12.5, (a, b); g.click('#cueB'); at(25, 12)
    g.reload(); g.wait_for_timeout(700); assert not g.is_checked('#link'); eq(g.evaluate('document.documentElement.scrollWidth-innerWidth'), 0)


@test
def LogPlayerでもラップ表を使える(e):
    # ログのない動画：表から周を選べる
    g = e.page('log.html'); g.click('#vph button'); g.fill('#url', 'https://youtu.be/abcdefghijk?t=20'); g.click('#done'); g.wait_for_timeout(700); g.click('#tbl'); g.fill('#tblT', '1\t0:30.500\n2\t0:25.250\n3\t0:28.125\n'); g.click('#tblOk'); g.wait_for_timeout(300)
    eq(g.locator('#laps button').all_inner_texts()[0].split(), ['L1', '25.25'], '1周目は動画の前なので作らない'); g.locator('#laps button').nth(1).click(); g.wait_for_timeout(500); eq(g.inner_text('#lapL'), 'L2'); assert '28.13' in g.inner_text('#lapT') or '28.12' in g.inner_text('#lapT')
    # ログのある動画：基準点とラップタイムの並びが合えば、押すだけで同期できる
    g = log_player(e); T = TRUE['old']; m = [100.0]; [m.append(round(m[-1] + t, 3)) for t in T]; g.evaluate("m=>LS.set('marks_abcdefghijk',JSON.stringify(m))", m); g.fill('#url', 'https://youtu.be/abcdefghijk'); g.click('#done'); g.wait_for_timeout(700)
    g.click('#syncM'); g.wait_for_timeout(500); assert not g.is_visible('#sync'); close_to([g.evaluate("+Object.entries(localStorage).find(([k])=>k.startsWith('sync_abcdefghijk'))[1]") + g.evaluate("dbGet('log').then(r=>courses.load().then(()=>{const l=parseLog(r.b);return build(l,courses.resolve(l).crs).laps[0].s}))")], [100], .15)
    g.evaluate("()=>{for(const k of Object.keys(localStorage))if(k.startsWith('sync_'))localStorage.removeItem(k);LS.set('marks_abcdefghijk','[1,50,99,151]')}"); g.reload(); g.wait_for_timeout(800); assert g.is_visible('#sync') and not g.is_visible('#syncM'), '合わない表では出さない'


@test
def 周を選ぶ欄に速い順の印が出る(e):
    g = two(e); g.evaluate("()=>LS.set('marks_SLOW_______','[0,61,121,184,243,307,369]')"); g.click('#loadA'); g.wait_for_timeout(500); eq([t.split()[2:] for t in g.locator('#selA option').all_inner_texts()[1:]], [['3rd'], ['2nd'], ['5th'], ['★'], [], ['4th'], []]); assert '2nd' in g.locator('#listA li').nth(1).inner_text()
    T = TRUE['old']; want = [(['★', '2nd', '3rd', '4th', '5th'] + [''] * 9)[sorted(T).index(t)] for t in T]
    g = log_player(e); eq([(t.split() + [''])[2] for t in g.locator('#ghost option').all_inner_texts()[1:]], want)
    g = log_diff(e, now=None); g.click('#done'); g.click('#pkB'); eq([b.locator('span').nth(3).inner_text() for b in g.locator('#plL button:not(.bs)').all()[1:]], want)


@test
def 以前の共有リンクはDiffPlayerで開く(e):
    g = two(e); g.click('#addA'); g.click('#shareOpen'); u = g.input_value('#expText'); assert '/diff.html#s=' in u, u
    g = e.page('#s=' + u.split('#s=')[1]); g.wait_for_timeout(700); assert g.url.endswith('/diff.html'), g.url; g.click('#impYes'); g.wait_for_timeout(400); eq(g.locator('#listA li').count(), 1)


@test
def 開き直しても操作できる(e):
    # 前回の動画・基準点・表示が残った状態で開き直しても、すべてのボタンが動く
    g = two(e); g.click('#addA'); g.click('#addB'); g.reload(); g.wait_for_timeout(900)
    eq(g.locator('iframe').count(), 2, '動画が戻る'); eq(g.locator('#listA li').count(), 1, '基準点が戻る')
    g.click('#shareOpen'); assert g.is_visible('#expText'), '共有'; g.click('#shareClose')
    g.click('#compactOn'); g.reload(); g.wait_for_timeout(900); assert g.is_visible('#compactOff'), 'コンパクト表示'; g.click('#compactOff')
    g.click('#logOpen'); g.wait_for_timeout(400); assert g.url.endswith('log.html')
    g.go_back(); g.wait_for_timeout(700); g.click('#dayOpen'); g.wait_for_timeout(400); assert g.url.endswith('day.html')


@test
def 記録が残った状態でも開ける(e):
    # Log Player・Log Diff も、動画・同期・表示の設定が残った状態で開き直す
    g = log_player(e); g.fill('#url', 'https://youtu.be/abcdefghijk'); g.click('#done'); g.wait_for_timeout(700); g.click('#syncGo'); g.select_option('#view', 'follow'); g.click('#zIn')
    g.reload(); g.wait_for_timeout(900); eq(g.locator('iframe').count(), 1); assert not g.is_visible('#sync'); g.click('#laps button[data-i="2"]'); g.wait_for_timeout(500); assert '2周目' in g.inner_text('#lapL')
    g = log_diff(e); g.click('#done'); g.click('#views [data-v=follow]'); g.click('#zIn'); g.click('#tv'); g.click('#al [data-a=t]'); g.locator('.hd').first.click(); g.click('.more .al [data-a=m]')
    g.reload(); g.wait_for_timeout(900); eq(g.get_attribute('#tv', 'aria-pressed'), 'false'); g.locator('.hd').first.click(); g.wait_for_timeout(300); assert g.is_visible('.more > canvas')


@test
def 基準点の共有(e):
    g = two(e); g.click('#addA'); g.click('#addB'); g.click('#shareOpen'); u = g.input_value('#expText')
    h = e.page(u[len(e.url):], w=1200, h=900); h.click('#impYes'); h.wait_for_timeout(400); eq([h.locator(f'#list{k} li').count() for k in 'AB'], [1, 1])


# ===== Dual Player =====
def vset(g, k, t):  # 模擬の動画を t 秒の所へ動かして、ページに知らせる
    g.frame_locator(f'#s{k} iframe').locator('#o').evaluate("(o,x)=>{t=x;tick();snd({event:'infoDelivery',info:{currentTime:x}})}", t); g.wait_for_timeout(150)


def vget(g): return [g.frame_locator(f'#s{k} iframe').locator('#o').evaluate('()=>{tick();return t}') for k in 'AB']


def dual(e, b_log=True):
    """A：old.bon4（計測開始＝動画の100秒）、B：new.bon4（同200秒）か、ログなしの動画"""
    g = e.page('dual.html', w=834, h=1130); g.click('#ctl [data-open]'); q = lambda k, i: g.locator('#dS section').nth('AB'.index(k)).locator(i)
    g.set_input_files('#fCrs', ALL); g.wait_for_timeout(400); q('A', 'input[type=file]').set_input_files(F('old.bon4')); g.wait_for_timeout(600)
    if b_log: q('B', 'input[type=file]').set_input_files(F('new.bon4', 'new.rcz')); g.wait_for_timeout(900)
    for k, v in (('A', 'abcdefghijk'), ('B', 'ABCDEFGHIJK')): q(k, 'input[type=text]').fill('https://youtu.be/' + v)
    g.click('#done'); g.wait_for_timeout(900)
    for k, t in (('A', 100), ('B', 200)):
        if k == 'B' and not b_log: continue
        vset(g, k, t); g.select_option(f'#s{k} .adj select', '1'); g.click(f'#s{k} .adj .pri'); g.wait_for_timeout(200)
    return g


def lap_to(g, k, n): g.click(f'#s{k} .pk'); g.locator('#plL button:not(.bs)').nth(n - 1).click(); g.wait_for_timeout(700)


@test
def Dualは周を選ぶだけで2本がそろう(e):
    g = dual(e); lap_to(g, 'A', 4); lap_to(g, 'B', 3); a, b = vget(g)
    assert abs(a - 100 - sum(TRUE['old'][:3])) < .1 and abs(b - 200 - sum(TRUE['new'][:2])) < .1, (a, b)
    g.click('#play'); g.wait_for_timeout(2500); c, d = vget(g); assert 1.8 < c - a < 3.2 and abs((c - a) - (d - b)) < .1, (c - a, d - b); g.click('#play'); g.wait_for_timeout(300)
    eq(g.inner_text('#play'), '同時再生'); g.reload(); g.wait_for_timeout(1200); assert '4周' in g.inner_text('#sA .pk') and '3周' in g.inner_text('#sB .pk'); eq(g.locator('.adj:visible').count(), 0, '同期を覚えている')


@test
def Dualはコーナーの終わりで止まり差が合う(e):
    g = dual(e); t = g.locator('#segs button:not(.addM)').all_inner_texts(); assert t[0].startswith('1周') and [int(x[0]) for x in t[1:]] == list(range(1, len(t))), ('コーナーの番号順', t); lap_to(g, 'A', 4); lap_to(g, 'B', 3); b = g.locator('#segs button').nth(1); d = b.locator('b').inner_text(); b.click(); g.wait_for_timeout(700); x = vget(g)
    eq(g.inner_text('#gap'), '0.00秒'); g.select_option('#rate', '2'); g.click('#play'); until(g, "document.querySelector('#play').textContent==='同時停止'"); until(g, "document.querySelector('#play').textContent==='同時再生'", '終わりで止まる', 20000); g.wait_for_timeout(400)
    y = vget(g); s = float(d.replace('−', '-')); assert abs((y[1] - x[1]) - (y[0] - x[0]) - s) < .15, (x, y, s); assert abs(float(g.inner_text('#gap').replace('−', '-').replace('秒', '')) - s) < .04, g.inner_text('#gap')


@test
def LogPlayerでコーナーへ移って繰り返す(e):
    g = log_player(e); g.click('#done'); g.wait_for_timeout(300); now = lambda: float(g.input_value('#seek')); g.select_option('#rate', '2'); on = lambda: g.locator('#cnr button').evaluate_all("l=>l.findIndex(b=>b.getAttribute('aria-pressed')==='true')"); C = g.locator('#cnr button'); lap = g.locator('#laps button'); q = [sum(TRUE['old'][:i]) for i in range(6)]
    # 繰り返さないとき：その周のそのコーナーへ飛ぶだけ。再生すると先へ進み、印も動く
    lap.nth(3).click(); g.wait_for_timeout(150); eq(on(), 0); C.nth(1).click(); g.wait_for_timeout(150); a = now(); eq(on(), 1); eq(g.inner_text('#play'), '再生', '止まっていれば、止まったまま移る'); assert q[3] < a < q[4], a
    g.click('#play'); g.wait_for_timeout(8000); assert now() > a + 12 and on() > 1, (a, now(), on()); lap.nth(1).click(); g.wait_for_timeout(150); assert q[1] < now() < q[1] + 3.5, '周のボタンは、周の頭へ'
    # 繰り返すとき
    g.click('#play'); g.check('#loop'); C.nth(1).click(); g.wait_for_timeout(100); a = now(); eq(g.inner_text('#play'), '一時停止', '押すとすぐ始まる'); L = []
    for _ in range(60): g.wait_for_timeout(150); L.append(now())
    back = [i for i in range(1, 60) if L[i] < L[i - 1] - 1]; assert back and min(L) > a - .3 and all(abs(L[i] - a) < .7 for i in back), (a, L); eq(on(), 1)
    lap.nth(3).click(); g.wait_for_timeout(100); b = now(); eq(on(), 1, '周を変えても、同じコーナー'); assert q[3] + 1 < b < q[4], b
    g.uncheck('#loop'); g.wait_for_timeout(int((max(L) - a) * 500) + 900); assert now() > b + max(L) - a, 'やめると先へ進む'
    g.check('#loop'); g.evaluate("t=>{const s=document.querySelector('#seek');s.value=t;s.dispatchEvent(new Event('input'))}", q[3] + 4); g.wait_for_timeout(100); eq(on(), 0, '別の所へ動かすと、そこのコーナーを繰り返す')
    # 動画と同期しているときは、動画が戻る
    g.click('.tools [data-open]'); g.fill('#url', 'https://youtu.be/abcdefghijk'); g.click('#done'); g.wait_for_timeout(900); assert not g.is_visible('#cnr') and not g.is_visible('#loop'), '同期するまでは出さない'
    g.click('#syncGo'); g.wait_for_timeout(300); v = lambda: g.frame_locator('#vid iframe').locator('#o').evaluate('()=>{tick();return t}'); C.nth(1).click(); g.wait_for_timeout(700); L = []
    for _ in range(60): g.wait_for_timeout(150); L.append(v())
    assert any(L[i] < L[i - 1] - 1 for i in range(1, 60)) and max(L) - min(L) < 25, L
    g.reload(); g.wait_for_timeout(700); assert g.is_checked('#loop'), '選んだほうを覚えている'


MEMO = lambda g, t: (g.click('.addM'), g.fill('#memoD input[type=text]', t), g.click('#memoD button.pri'), g.wait_for_timeout(250))


@test
def 場所にメモを付けて別の周や別の走行で飛べる(e):
    g = log_player(e); g.click('#done'); g.wait_for_timeout(300); now = lambda: float(g.input_value('#seek')); q = [sum(TRUE['old'][:i]) for i in range(7)]; to = lambda t: (g.evaluate("t=>{const s=document.querySelector('#seek');s.value=t;s.dispatchEvent(new Event('input'))}", t), g.wait_for_timeout(150)); M = g.locator('#cnr button:not(.addM)', has_text='✎')
    to(q[2] + 21); t0 = now() - q[2]; g.click('.addM'); assert '3周目' in g.inner_text('#memoD') or '2周目' in g.inner_text('#memoD'); g.click('#memoD button.pri'); assert '入れてください' in g.inner_text('#memoD'), '空のままでは保存しない'; g.fill('#memoD input[type=text]', 'ここで踏みすぎて外へ流れた気がする'); g.click('#memoD button.pri'); g.wait_for_timeout(250)
    eq(g.locator('#memoD').count(), 0); eq(M.count(), 1); eq(M.inner_text(), '✎ ここで踏みすぎて外へ流れた…'); m = g.evaluate("memoAll()[0]"); assert m['lap'] and m['run'] and len(m['c']) == 2 and m['h'] is not None and 'vid' not in m
    # 別の周へ：その地点の手前へ飛び、印が付く
    g.locator('#laps button').nth(4).click(); g.wait_for_timeout(150); M.click(); g.wait_for_timeout(150); assert q[4] < now() < q[5] and abs(now() - q[4] - (t0 - 4)) < 2.5, (now() - q[4], t0); eq(M.get_attribute('aria-pressed'), 'true')
    g.click('.addM'); g.click('#memoD >> text=その場面へ'); g.wait_for_timeout(200); assert q[2] - 1 < now() < q[3], '書いた周へ戻る'
    # 別の走行でも出る。離れたコースでは出ない
    g.click('.tools [data-open]'); g.set_input_files('#fLog', F('new.bon4')); g.wait_for_timeout(900); g.click('#done'); eq(M.count(), 1); g.evaluate("()=>{const m=memoAll()[0];memoPut({...m,id:'far',c:[m.c[0]+.1,m.c[1]]});memoPut({...m,id:'back',h:m.h+Math.PI})}"); g.reload(); g.wait_for_timeout(700); eq(M.count(), 1, '遠い所と、逆向きに走る所のメモは出さない'); g.evaluate("memoDel('far');memoDel('back')")
    # Dual Player：区間として選べ、差も出る。「続ける」で抜けたらコーナーへ移る
    d = dual(e); MEMO(d, '縁石に乗りすぎ'); S = d.locator('#segs button:not(.addM)', has_text='✎'); eq(S.count(), 1); S.click(); d.wait_for_timeout(400); eq(S.get_attribute('aria-pressed'), 'true'); assert re.search(r'[+−]?\d\.\d\d', S.inner_text())
    d.select_option('#rate', '2'); d.click('[data-e=go]'); d.click('#play'); until(d, "!/✎/.test(document.querySelector('#segs [aria-pressed=true]').textContent)", 'コーナーへ移る', 20000); assert 'メモの手前からの差' in d.inner_text('#gapT')
    # 直す・消す
    d.click('.addM'); d.click('#memoD >> text=直す'); d.fill('#memoD input[type=text]', '縁石'); d.click('#memoD button.pri'); d.wait_for_timeout(250); assert '縁石' in S.inner_text() and '乗り' not in S.inner_text(); d.click('.addM'); d.click('#memoD >> text=消す'); eq(S.count(), 1); d.click('#memoD >> text=もう一度押すと消す'); d.wait_for_timeout(200); eq(S.count(), 0); eq(d.evaluate('memoAll()'), [])


@test
def メモはログを限れてコーナーの間に並ぶ(e):
    g = log_player(e); g.click('#done'); g.wait_for_timeout(300); g.locator('#cnr button').nth(1).click(); [g.click('[data-s="1"]') for _ in range(3)]; g.wait_for_timeout(200); T = lambda s='#cnr button:not(.addM)', p=g: [t.split('\n')[0].split('（')[0] for t in p.locator(s).all_inner_texts()]
    g.click('.addM'); g.fill('#memoD input[type=text]', '限定'); g.check('#memoD label >> nth=0 >> input'); g.click('#memoD button.pri'); g.wait_for_timeout(200); MEMO2 = T(); i = MEMO2.index('✎ 限定'); assert 0 < i < len(MEMO2) - 1 and MEMO2[i - 1] in ('1コーナー', '2コーナー') and MEMO2[i + 1].endswith('コーナー'), MEMO2; eq(g.evaluate('memoAll()[0].own'), True)
    # 間に並べない設定。コーナーのボタンは、並びが変わっても正しい所へ飛ぶ
    b = g.locator('#cnr button', has_text='3コーナー'); b.click(); g.wait_for_timeout(150); eq(b.get_attribute('aria-pressed'), 'true'); t = float(g.input_value('#seek')); g.click('.addM'); assert g.is_checked('#memoD label >> nth=0 >> input'), '前に選んだほうを覚えている'; g.uncheck('#memoD label >> nth=1 >> input'); g.click('#memoD >> text=閉じる'); g.wait_for_timeout(150); eq(T()[-1], '✎ 限定'); b.click(); g.wait_for_timeout(150); assert abs(float(g.input_value('#seek')) - t) < .2; g.evaluate("LS.set('memoMix','1')")
    # ほかのログでは出ない。外すと出る
    M = g.locator('#cnr button:not(.addM)', has_text='✎'); load = lambda f: (g.click('.tools [data-open]'), g.set_input_files('#fLog', F(f)), g.wait_for_timeout(900), g.click('#done'), g.wait_for_timeout(200)); load('new.bon4'); eq(M.count(), 0); load('old.bon4'); eq(M.count(), 1)
    g.click('.addM'); assert 'このログだけ' in g.inner_text('#memoD'); g.click('#memoD >> text=直す'); g.uncheck('#memoD label >> nth=0 >> input'); g.click('#memoD button.pri'); load('new.bon4'); eq(M.count(), 1)
    # 番号が変わっても（周で分けたときなど）、書いた時刻に走っていたログなら出る
    r = g.evaluate("()=>{const m={...memoAll()[0],own:true,run:'x'};memoPut(m);return 1}"); load('new.bon4'); eq(M.count(), 0); load('old.bon4'); eq(M.count(), 1)


@test
def LogDiffとDiffPlayerでもメモを使える(e):
    g = dual(e); MEMO(g, 'ここ'); g.evaluate("videos.keep('abcdefghijk')"); g.goto(e.url + 'day.html'); g.wait_for_timeout(300); g.evaluate("localStorage.setItem('digestAuto','0')"); g.click('#empty button'); g.set_input_files('#fPast', F('old.bon4')); g.wait_for_timeout(900); g.set_input_files('#fNow', F('new.bon4')); g.wait_for_timeout(900); g.click('#done')
    L = lambda: [t.split('\n')[0] for t in g.locator('.hd b').all_inner_texts()]; n = len(L()); i = L().index('✎ ここ'); near = L()[i - 1]; assert i > 0 and near.endswith('コーナー')
    h = g.locator('.hd', has_text='✎ ここ'); assert re.search(r'[+−]\d\.\d\d', h.inner_text()); h.click(); g.wait_for_timeout(300); assert g.is_visible('.more > canvas') and g.locator('.more', has_text='名前を付ける').count() == 0; g.click('text=メモを直す・消す'); g.fill('#memoD input[type=text]', 'あそこ'); g.uncheck('#memoD label >> nth=1 >> input'); g.click('#memoD button.pri'); g.wait_for_timeout(300); eq(L()[-1], '✎ あそこ', '設定を切ると一番下'); assert g.is_visible('.more > canvas'), '開いたまま'
    g.click('text=動画で見る'); g.wait_for_url('**/dual.html'); g.wait_for_timeout(1200); assert 'あそこ' in g.inner_text('#segs [aria-pressed=true]')
    # グラフで選んだ場所に付ける。選ぶ前は付けられない
    g.goto(e.url + 'day.html'); g.wait_for_timeout(700); g.click('#memoB'); assert not g.is_visible('#memoD input[type=text]') and 'なぞって' in g.inner_text('#memoD'); g.click('#memoD >> text=閉じる'); b = g.locator('#sp').bounding_box(); g.mouse.click(b['x'] + b['width'] * .6, b['y'] + 30); g.wait_for_timeout(200); g.click('#memoB'); assert '今日の' in g.inner_text('#memoD'); g.fill('#memoD input[type=text]', '二つ目'); g.click('#memoD button.pri'); g.wait_for_timeout(200); eq(len(L()), n + 1)
    # Diff Player：同期した走行があれば、今の周のその地点へ。連動していれば、もう片方も自分の周で同じ地点へ
    g.goto(e.url + 'diff.html'); g.click('#compactOff') if g.is_visible('#compactOff') else None; t = lambda k: g.frame_locator(f'#pl{k} iframe').locator('#o').evaluate('()=>{tick();return t}')
    for k, u in (('A', 'abcdefghijk?t=%d' % (100 + sum(TRUE['old'][:2]) + 30)), ('B', 'ABCDEFGHIJK?t=%d' % (200 + sum(TRUE['new'][:1]) + 30))): g.fill('#url' + k, 'https://youtu.be/' + u); g.click('#load' + k)
    g.wait_for_timeout(1500); m = g.locator('#mmA button', has_text='あそこ'); eq(m.count(), 1); eq(g.locator('#mmB button', has_text='あそこ').count(), 1); m.click(); g.wait_for_timeout(700); a, b = t('A') - 100, t('B') - 200; assert sum(TRUE['old'][:2]) - .5 < a < sum(TRUE['old'][:3]) and TRUE['new'][0] - .5 < b < sum(TRUE['new'][:2]), (a, b)
    # 同期していない動画は、時刻のメモ
    g.fill('#urlB', 'https://youtu.be/zzzzzzzzzzz?t=50'); g.click('#loadB'); g.wait_for_timeout(900); eq(g.locator('#mmB button').count(), 1); g.click('#mmB .addM'); g.fill('#memoD input[type=text]', '動画メモ'); g.click('#memoD button.pri'); g.wait_for_timeout(200); g.click('[data-k=B][data-d="1"]'); g.locator('#mmB button', has_text='動画メモ').click(); g.wait_for_timeout(600); assert abs(t('B') - 48) < .6, t('B')


@test
def 目標と全体の課題を自分で書ける(e):
    g = garage(e, 'old.bon4', n=1); g.goto(e.url); g.wait_for_timeout(900); I = '#goalD .todo > .row input'; add = lambda t: (g.fill(I, t), g.click('#goalD .todo > .row button'), g.wait_for_timeout(100))
    assert '書いておけます' in g.inner_text('.lifeC'); g.click('.lifeC'); add('目線を遠くに'); add('力を抜く'); g.click('#goalX'); t = g.inner_text('.lifeC'); assert '目線を遠くに' in t and '力を抜く' in t
    # コースの目標。全体とは混ざらない
    if not g.locator('.crs.on').count(): g.locator('.ch').click(); g.wait_for_timeout(300)
    g.click('.goalC0'); eq(g.locator('#goalD .goalI').count(), 0); add('縁石の手前で抜く'); g.click('#goalX'); assert '縁石の手前' in g.inner_text('.goalC') and '目標1つ' in g.inner_text('.ch') and '縁石' not in g.inner_text('.lifeC')
    # 直す・できた・戻す・消す
    g.click('.lifeC'); g.click('[aria-label="「力を抜く」を直す"]'); g.fill('[aria-label="内容を直す"]', '肩の力を抜く'); g.click('#goalD >> text=保存'); g.click('[aria-label="「目線を遠くに」をできた"]'); assert 'できたもの（1）' in g.inner_text('#goalD'); g.click('#goalX'); t = g.inner_text('.lifeC'); assert '肩の力を抜く' in t and '目線' not in t
    g.click('.lifeC'); g.click('#goalD summary'); g.click('[aria-label="「目線を遠くに」を戻す"]'); b = g.locator('[aria-label="「目線を遠くに」を消す"]'); b.click(); b.click(); g.click('#goalX'); assert '目線' not in g.inner_text('.lifeC')
    # Log Diff・Log Garage・まとめにも出る。まとめでは、できたと付けられる
    g.goto(e.url + 'day.html'); g.wait_for_timeout(500); assert '縁石の手前' in g.inner_text('#goal0'); g.goto(e.url + 'garage.html'); g.wait_for_timeout(600); assert '縁石の手前' in g.inner_text('.goalC')
    g.click('#exp'); g.wait_for_selector('#outF', state='visible')
    with g.expect_download() as d: g.click('#outF')
    f = D / 'todo.garage'; d.value.save_as(f); h = garage(e, n=0); h.set_input_files('#fAny', str(f)); until(h, "document.querySelectorAll('.run').length===1", ms=20000); h.wait_for_timeout(300); eq(sorted(h.evaluate("todoAll().map(t=>t.n)")), ['縁石の手前で抜く', '肩の力を抜く'])
    h.locator('.run').first.click(); h.click('#runB [aria-label="まとめ 開く"]'); h.wait_for_selector('#digOwn'); b = h.locator('#digOwn button'); b.click(); eq(b.inner_text(), '✓ できた'); h.click('#digX'); h.wait_for_timeout(300); eq(h.locator('.goalC').count(), 0)


@test
def マーカーで区切るとセクタータイムが出る(e):
    g = log_player(e); g.click('#done'); g.wait_for_timeout(300); q = [sum(TRUE['old'][:i]) for i in range(7)]; lap = lambda i: (g.locator('#laps button').nth(i).click(), g.wait_for_timeout(200)); assert not g.is_visible('#secR')
    def mark(n, name=''):
        lap(1); [g.click('[data-s="5"]') for _ in range(n)]; g.wait_for_timeout(200); g.click('.addM'); g.click('#memoD [data-kind=sec]'); g.fill('#memoD input[type=text]', name); g.click('#memoD button.pri'); g.wait_for_timeout(250)
    lap(1); g.click('.addM'); g.click('#memoD [data-kind=sec]'); g.click('#memoD button.pri'); assert '計測線に近すぎます' in g.inner_text('#memoD'); g.click('#memoD >> text=閉じる')
    mark(3); mark(6, '登り'); S = g.locator('#secR button'); eq(S.count(), 3); assert S.nth(2).inner_text().startswith('S3（登り〜）'); eq(g.locator('#cnr button:not(.addM)', has_text='✎').count(), 0, 'メモとしては出さない')
    T = lambda: [float(re.search(r'\d+\.\d\d', t.split('\n')[-1]).group()) for t in S.all_inner_texts()]
    for i in (1, 3, 4): lap(i); assert abs(sum(T()) - TRUE['old'][i]) < .06, (T(), TRUE['old'][i])
    lap(3); S.nth(1).click(); g.wait_for_timeout(150); eq(S.nth(1).get_attribute('aria-pressed'), 'true'); t = float(g.input_value('#seek')) - q[3]; assert abs(t - T()[0] - .2) < 1.8, (t, T())
    # 1mずつ動かせる。近すぎる所には付けられない
    a = T()[0]; g.click('.addM'); [g.locator('#memoD >> text=＋5m').first.click() for _ in range(2)]; g.click('#memoD >> text=閉じる'); g.wait_for_timeout(200); assert .1 < T()[0] - a < 1, (a, T())
    # Dual Player と Log Diff とまとめ
    z = g.evaluate("LS.get('memos')"); d = dual(e); d.evaluate("z=>LS.set('memos',z)", z); d.reload(); d.wait_for_timeout(1200); s = d.locator('#segs button'); assert [x.split('（')[0][:2] for x in s.all_inner_texts()[1:4]] == ['S1', 'S2', 'S3']; lap_to(d, 'A', 4); lap_to(d, 'B', 3); D3 = [float(s.nth(i).locator('b').inner_text().replace('−', '-')) for i in range(4)]; assert abs(sum(D3[1:]) - D3[0]) < .03, D3
    d.select_option('#rate', '2'); d.click('[data-e=go]'); s.nth(1).click(); d.click('#play'); until(d, "document.querySelectorAll('#segs button')[2].getAttribute('aria-pressed')==='true'", '次のセクターへ移る', 25000); assert 'S1の頭からの差' in d.inner_text('#gapT')
    d.goto(e.url + 'day.html'); d.wait_for_timeout(300); d.evaluate("localStorage.setItem('digestAuto','0')"); d.click('#empty button'); d.set_input_files('#fPast', F('old.bon4')); d.wait_for_timeout(900); d.set_input_files('#fNow', F('new.bon4')); d.wait_for_timeout(900); d.click('#done'); R = d.locator('#list table tr'); eq(R.count(), 4); c = [[float(x.replace('−', '-').split(' ')[0]) for x in R.nth(i).locator('td').all_inner_texts()[1:]] for i in (1, 2, 3)]
    for k, n in ((0, 'old'), (1, 'new')): assert abs(sum(r[k] for r in c) - min(TRUE[n])) < .05, c
    assert all(abs(r[1] - r[0] - r[2]) < .011 for r in c), c
    d.click('#digB'); d.wait_for_selector('#digSec'); d.click('#digSec summary'); d.wait_for_timeout(200); eq(d.locator('#digSec details tr').count(), len(TRUE['new']) + 1)


@test
def LogPlayerのタイム表から場面へ飛べる(e):
    g = log_player(e, w=810, h=1030); g.click('#done'); g.wait_for_timeout(300); n = len(TRUE['old']); rows = lambda: [[x.strip() for x in g.locator('#ltT tbody tr').nth(i).locator('td,th').all_inner_texts()] for i in range(n)]; cur = lambda: g.inner_text('#laps button.on').split('周')[0]
    g.click('#ltB'); eq(g.locator('#ltT tbody tr').count(), n); R = rows(); k = len(R[0]) - 3; assert k > 2; F = [float(x) for x in g.locator('#ltT tfoot td').all_inner_texts()[:k]]
    sec = lambda s: sum(float(v) * 60 ** i for i, v in enumerate(reversed(s.split(':'))))
    for i, r in enumerate(R): eq(r[0], str(i + 1)); assert abs(sec(r[-2]) - TRUE['old'][i]) < .05 and abs(sum(float(x) for x in r[1:1 + k]) - TRUE['old'][i]) < .08, r
    ok = [i for i in range(n) if TRUE['old'][i] <= min(TRUE['old']) * 1.1]; assert all(F[j] == min(float(R[i][j + 1]) for i in ok) for j in range(k)), F; best = TRUE['old'].index(min(TRUE['old'])); eq(R[best][-1], 'Best'); eq(g.locator('#ltT .top').count(), k + 2)
    assert abs(sec(g.locator('#ltT tfoot td').nth(k).inner_text()) - sum(F)) < .05
    # 見出しでグラフが替わり、タイムでその場面へ
    assert g.inner_text('#ltP').startswith('1周の'); g.locator('#ltT thead button').nth(1).click(); assert g.inner_text('#ltP').startswith('2コーナー'); eq(g.locator('#ltT thead [aria-pressed=true]').count(), 1)
    g.locator('#ltT tbody tr').nth(3).locator('td').nth(1).click(); g.wait_for_timeout(250); assert not g.is_visible('#lt'); eq(cur(), '4'); eq(g.locator('#cnr [data-c]').nth(1).get_attribute('aria-pressed'), 'true')
    g.click('#ltB'); eq(g.locator('#ltT .now').inner_text().split()[0], '4'); g.locator('#ltT tbody tr').nth(1).locator('button').first.click(); g.wait_for_timeout(200); eq(cur(), '2')
    # セクター
    g.click('#ltB'); g.click('[data-lt=s]'); assert 'マーカー' in g.inner_text('#ltN'); g.click('#ltX'); [g.click('[data-s="5"]') for _ in range(3)]; g.click('.addM'); g.click('#memoD [data-kind=sec]'); g.click('#memoD button.pri'); g.wait_for_timeout(250)
    g.click('#ltB'); eq([x.split('\n')[0] for x in g.locator('#ltT thead button').all_inner_texts()], ['S1', 'S2', 'タイム'], '選んだほうを覚えている'); r = rows()[2]; assert abs(float(r[1]) + float(r[2]) - TRUE['old'][2]) < .06, r
    # スマホでは、タイムを先に。画面に収まる
    g.set_viewport_size({'width': 393, 'height': 790}); g.wait_for_timeout(300); eq(g.locator('#ltT thead button').first.inner_text(), 'タイム'); b = g.locator('#lt').bounding_box(); assert b['x'] >= 0 and b['x'] + b['width'] <= 393 and b['y'] + b['height'] <= 790 and g.locator('#ltC').bounding_box()['height'] > 80
    # 横にスクロールしても、周・タイム・差は動かない
    g.click('[data-lt=c]'); g.wait_for_timeout(200); X = lambda: g.locator('#ltT tr').evaluate_all("l=>l.map(r=>[r.children[0],r.querySelector('.f1'),r.querySelector('.f2')].map(c=>Math.round(c.getBoundingClientRect().x)))"); a = X(); g.evaluate("document.querySelector('#ltT').scrollLeft=9999"); g.wait_for_timeout(100); assert g.evaluate("document.querySelector('#ltT').scrollLeft") > 30; eq(X(), a); assert a[0][0] < a[0][1] < a[0][2] and all(abs(x - y) < 2 for r in a for x, y in zip(r, a[0])), a; g.click('#ltX')


@test
def LogPlayerの操作は縦画面でコース図の下に収まる(e):
    g = log_player(e, w=810, h=1030); g.click('#done'); g.wait_for_timeout(300); B = lambda q: g.locator(q).bounding_box(); ids = ['#play', '#loopL', '#laps', '#bst', '#cnr', '[data-s="-5"]', '[data-s="5"]']
    def below(h):
        m = B('#map')
        for q in ids: b = B(q); assert b['y'] >= m['y'] + m['height'] and b['x'] + b['width'] <= m['x'] + m['width'] + 1 and b['y'] + b['height'] <= h and b['height'] > 30, (q, b, m)
    below(1030); assert g.evaluate("document.querySelector('#ops').scrollHeight<=document.querySelector('#ops').clientHeight"), 'スクロールなしで届く'
    g.set_viewport_size({'width': 393, 'height': 790}); g.wait_for_timeout(300); below(790)
    g.click('#play'); g.wait_for_timeout(500); g.set_viewport_size({'width': 1080, 'height': 760}); g.wait_for_timeout(400); assert not g.is_visible('#ops'); eq(g.inner_text('#play'), '一時停止', '向きを変えても止まらない')
    eq(g.evaluate("['play','loopL','laps','bst','cnr','secR'].every(i=>document.querySelector('.panel').contains(document.getElementById(i)))&&document.querySelectorAll('.tools [data-s]').length"), 4); eq(g.locator('#laps button.on').count(), 1)
    g.click('#play'); g.set_viewport_size({'width': 810, 'height': 1030}); g.wait_for_timeout(300); below(1030); g.locator('#laps button').nth(2).click(); g.wait_for_timeout(150); eq(g.inner_text('#laps button.on').split('周')[0], '3')


@test
def デジスパイスのセクター情報を読み込める(e):
    g = log_player(e); g.set_input_files('#fCrs', F('sector.sci', 'far.sci')); g.wait_for_timeout(500); n = g.inner_text('#crsNote'); assert '2本を、マーカー' in n and '1本を、マーカー' in n, n
    M = lambda: g.evaluate("LS.get('memos')&&memoAll().filter(m=>m.k==='sec').length"); g.click('#done'); g.wait_for_timeout(300); S = g.locator('#secR button'); eq([x.split('\n')[0] for x in S.all_inner_texts()], ['S1', 'S2', 'S3'], '別のコースの分は出ない'); eq(M(), 3)
    at = lambda: g.evaluate("async()=>{const r=openRec(await dbGet('log')),o=build(r.log,courses.resolve(r.log).crs);return [o.len,...secPts(o).map(p=>p.m)]}"); L, a, b = at(); assert abs((b - a) / L - .4) < .01, (L, a, b); assert g.evaluate("async()=>{const r=openRec(await dbGet('log')),o=build(r.log,courses.resolve(r.log).crs);return secPts(o).every(p=>Math.hypot(o.ref[p.m][0]-(p.memo.c[0]-o.lo0)*o.kx,o.ref[p.m][1]-(p.memo.c[1]-o.la0)*o.ky)<4)}"), '線のある所で区切る'
    # もう一度入れても増えない。動かすと、ふつうのマーカーになる
    g.click('.tools [data-open]'); g.set_input_files('#fCrs', F('sector.sci')); g.wait_for_timeout(400); g.click('#done'); eq(M(), 3); g.click('.addM'); assert 'デジスパイス' in g.inner_text('#memoD'); g.locator('#memoD button', has_text='＋5m').first.click(); g.click('#memoD >> text=閉じる'); assert abs(at()[1] - a - 5) <= 2, (at(), a); eq(g.evaluate("memoAll().filter(m=>m.ln).length"), 2)
    # 書き出して、別の端末に足す
    b64 = g.evaluate("async()=>{const b=new Uint8Array(await new Blob([JSON.stringify(memoAll())]).arrayBuffer());return new TextDecoder().decode(b)}"); assert b64.count('"ln"') == 2
    # Log Garage からも入る
    k = garage(e, 'old.bon4', n=1); k.set_input_files('#fAny', F('sector.sci')); k.wait_for_timeout(600); assert 'セクター情報を1件' in k.inner_text('#msg'); eq(k.evaluate("memoAll().length"), 2)
    eq(k.evaluate("async()=>{const a=JSON.stringify(memoAll()),f=(await garageExport(()=>{})).file,b=await f.arrayBuffer();LS.set('memos','[]');const z=await garageRead(b);await garageImport(z);return JSON.stringify(memoAll().map(m=>m.ln))===JSON.stringify(JSON.parse(a).map(m=>m.ln))}"), True, '書き出しに線も入る')


@test
def コースごとのタイムの推移が出る(e):
    g = garage(e, 'old.bon4', n=1); until(g, "/℃/.test(document.querySelector('.run').textContent)"); H = lambda: (g.goto(e.url), g.wait_for_timeout(900), g.locator('.crs.on').count() or g.locator('.ch').first.click(), g.wait_for_timeout(500)); H(); eq(g.locator('.trC').count(), 0, '1日だけなら出さない')
    g = garage(e, 'old.bon4', 'new.bon4', n=2); until(g, "(document.querySelector('#list').textContent.match(/℃/g)||[]).length>1"); o, w = min(TRUE['old']), min(TRUE['new']); H(); t = g.inner_text('.trC'); assert '2日・2本' in t and ('はじめの日がベスト' if w >= o else f'{o - w:.2f}秒 速く') in t, t
    g.click('.trC'); B = lambda: g.inner_text('#trD .trB'); t = B(); assert '2030/5/1' in t and f'{w:.2f}' in t and f'{abs(w - o):.2f}秒' in t and 'くもり' in t and '℃' in t, t; assert g.is_disabled('#trD >> text=次 ›'); g.click('#trD >> text=‹ 前'); assert '2030/4/1' in B() and '★' in B() and not g.is_visible('#trGo'), B()
    # グラフを押すと近い点へ。Log Diff では、選んだ走行が今日、その前が過去
    b = g.locator('#trD canvas').bounding_box(); g.mouse.click(b['x'] + b['width'] - 20, b['y'] + 60); assert '2030/5/1' in B(); g.click('#trGo'); g.wait_for_url('**/day.html'); g.wait_for_timeout(900); t = g.inner_text('#pkA') + g.inner_text('#pkB'); assert f'{o:.2f}' in t and f'{w:.2f}' in t, t
    # 同じ日に2本、遅い走行、雨、別の車、ほかの人。日ごとは一番速い走行だけ
    g.evaluate("""async()=>{const L=await garage.list(),a=L[0],D=86400,add=(id,d,best,x={})=>garage.put({...a,id,abs:a.abs+d,end:a.end+d,best,avg:best+.5,...x});
      await add('t1',3600,a.best-.2);await add('t2',D*3,a.best*1.3);await add('t3',D*60,a.best-1,{wx:{t:8,c:61}});await add('t4',D*400,a.best-1.5);await add('t5',D*61,a.best-5,{car:'カート'});await add('t6',D*62,a.best-9,{drv:'Bさん'})}"""); H(); t = g.inner_text('.crs.on'); c = g.locator('.crs.on .cars button', has_text='車が未設定'); c.click(); g.wait_for_timeout(300); t = g.inner_text('.trC'); assert '5日・6本' in t and f'{.2 - .2 + 1.3:.2f}秒 速く' in t, t
    g.click('.trC'); assert '2031/5/' in B() and '★' in B() and '雨' in g.inner_text('#trD') and '▽' in g.inner_text('#trD'); g.click('[data-by=runs]'); assert '2031/5/' in B(); [g.click('#trD >> text=‹ 前') for _ in range(5)]; assert '1本目' in B() and f'{o:.2f}' in B(), B(); g.click('[data-by=days]'); assert f'{o - .2:.2f}' in B() and '2本のうち' in B(), B()
    b = g.locator('#trD').bounding_box(); assert b['x'] >= 0 and b['x'] + b['width'] <= 393 and g.evaluate("document.querySelector('#trD').scrollWidth<=document.querySelector('#trD').clientWidth"); g.click('#trX'); g.wait_for_timeout(200); eq(g.locator('#trD').count(), 0)


@test
def コーナーの摩擦円が出る(e):
    g = log_diff(e); g.click('#done'); g.wait_for_timeout(400); g.locator('.hd').first.click(); g.wait_for_timeout(600); eq(g.locator('.fc').count(), 1); px = lambda: g.evaluate("document.querySelector('.fc canvas').toDataURL()"); a = px(); assert g.evaluate("(()=>{const c=document.querySelector('.fc canvas');return new Set(c.getContext('2d').getImageData(0,0,c.width,c.height).data).size})()") > 20, '描いてある'
    b = g.locator('.more > canvas').first.bounding_box(); g.mouse.move(b['x'] + 60, b['y'] + 50); g.mouse.down(); g.mouse.move(b['x'] + b['width'] * .5, b['y'] + 50, steps=4); g.mouse.up(); g.wait_for_timeout(200); assert px() != a, 'なぞった位置が点で出る'
    w = g.locator('.fc').bounding_box(); assert w['x'] >= 0 and w['x'] + w['width'] <= 393
    # 計算：Gは v²/r と合う。数字は、2つのログの周がほとんど重ならないときだけ
    R = g.evaluate("""async()=>{const r=openRec(await dbGet('dayPast')),o=build(r.log,courses.resolve(r.log).crs),c=corners(o)[0],P=fcPts(o,o.best,c),q=pick(o.best.p,'m',P[20][2]),x=o.at(o.best.s+q.t);
      const mk=V=>{const ps=V.map((v,i)=>({n:i+1,s:0,T:10+i*.01,v}));return {laps:ps,best:ps[0]}},was=fcLow;globalThis.T=(x,y)=>{const A=mk(x),B=mk(y),c={a:0,b:1,e:1};for(const o of [A,B])for(const l of o.laps)fcMemo.set(l,new Map([['0_1',l.v==null?[]:Array.from({length:12},(_,i)=>[i<10?l.v*.8:0,i<10?-l.v*.6:0,i/12])]]));const d=fcDiff(A,B,c);return d&&[+d.a.m.toFixed(3),+d.b.m.toFixed(3)]};
      return {near:Math.abs(P[20][0]-x.ay)<.1&&Math.abs(P[20][1]-x.ax)<.1,gap:T([.8,.82,.84,.86,.9],[.6,.61,.62,.63,.64,.64,.65,.66,.67,.95]),mix:T([.7,.8,.9,1],[.6,.75,.85,.95]),few:T([.9,.9,.9],[.5,.5,.5,.5]),none:T([.9,.9,.9,.9],[.5,.5,.5,.5,null,null])}}""")
    eq(R, {'near': True, 'gap': [.84, .64], 'mix': None, 'few': None, 'none': None})
    # 片方だけのログでも出る。1秒ごとのGPSのログが入っているときは出さない
    g = log_diff(e, now=None); g.click('#done'); g.wait_for_timeout(300); g.locator('.hd').first.click(); g.wait_for_timeout(500); eq(g.locator('.fc').count(), 1); eq(g.locator('.fcV').count(), 0)
    g = log_diff(e, now='new.rcz'); g.click('#done'); g.wait_for_timeout(300); g.locator('.hd').first.click(); g.wait_for_timeout(500); eq(g.locator('.fc').count(), 0)


@test
def コーナーごとに試すことが出る(e):
    g = log_diff(e); g.click('#done'); g.wait_for_timeout(400)
    R = g.evaluate("""()=>{const F={brk:0,low:0,v:[60,60],out:0,on:null,thr:null,g:[.9,.9],dip:[.8,.8],into:[100,100],pre:null},T=(o,d=.2,rel=null)=>{const f={...F,...o};f.v=[60,60+f.low];const r=tipText(f,d,{dip:true},rel);return r?r.t+'｜'+r.w:null};
      return {same:T({},.03),none:T({}),late:T({brk:10,low:-3}),lateOut:T({brk:10,out:-4}),early:T({brk:-10}),earlySlow:T({brk:-10,low:-4,g:[.9,.7]}),against:T({brk:-10},.2,'early'),roll:T({low:-3,g:[.9,.7]}),tight:T({low:-3}),hole:T({low:-3,g:[.9,.8],dip:[.8,.6]}),rush:T({low:3,out:-4}),thr:T({thr:-20}),entry:T({pre:[100,92]}),before:T({pre:[100,92],into:[100,92]}),arrive:T({brk:10,low:-3,into:[100,92]}),lowG:T({dip:[.8,.4]}),good:T({brk:-10,low:3,g:[.8,1]},-.2),goodLate:T({brk:10},-.2),noData:T({brk:null,g:[null,null],dip:[null,null],low:-3})}}""")
    has = lambda k, *w: [None for x in w if x not in (R[k] or '') and (_ for _ in ()).throw(AssertionError((k, x, R[k])))]
    eq([R[k] for k in ('same', 'none', 'lowG')], [None, None, None], '差がないときと、Gが低いだけのときは言わない')
    has('late', '手前から（まず5m）｜', '10m奥から'); has('lateOut', '手前から', '立ち上がりが遅れて'); has('early', '奥から（まず5m）｜', '10m手前から'); has('earlySlow', '奥から', '60km/h', '余裕'); assert '奥から' not in (R['against'] or ''), R['against']
    has('roll', '早めに抜いて 60km/h', '余裕'); has('tight', '大きく曲がって', '小さく曲がって'); has('hole', '少しずつ抜き', '一度抜けて'); has('rush', '早くアクセル'); has('thr', 'アクセルを早めに'); has('entry', '落としすぎない', '100→92'); has('before', '前のコーナー'); has('good', '手前から', '多く使えて'); has('goodLate', '奥から'); has('noData', '60km/h')
    assert '奥から' not in R['arrive'] and '前のコーナー' in R['arrive'], R['arrive']
    # 画面：一覧に出て、開くと理由が出る。位置の粗いログでは出さない
    n = g.locator('.tip').count(); assert n > 0; g.locator('.hd:has(.tip)').first.click(); g.wait_for_timeout(400); eq(g.locator('.tipW').count(), 1)
    g = log_diff(e, now='new.rcz'); g.click('#done'); g.wait_for_timeout(300); eq(g.locator('.tip').count(), 0)


@test
def コース図に減速の始まりが出る(e):
    g = log_player(e, w=810, h=1030); g.click('#done'); g.wait_for_timeout(300); px = lambda: g.evaluate("document.querySelector('#mc').toDataURL()"); assert g.is_visible('#brkB'); a = px(); eq(g.get_attribute('#brkB', 'aria-pressed'), 'true'); g.click('#brkB'); g.wait_for_timeout(200); assert px() != a, '消せる'; g.reload(); g.wait_for_timeout(700); eq(g.get_attribute('#brkB', 'aria-pressed'), 'false', '選んだほうを覚えている'); g.click('#brkB')
    R = g.evaluate("""async()=>{const r=openRec(await dbGet('log')),C=courses.resolve(r.log).crs,o=build(r.log,C),cs=corners(o),q=o.best,B=brakesOf(o,q,cs),i=B.findIndex((b,i)=>i&&b&&b.m<part(q,cs[i],o.len).low.m-15);if(i<0)return 'なし';
      const b=B[i],same=Math.abs(b.m-part(q,cs[i],o.len).brk)<1e-6,end=b.P[b.P.length-1],low=part(q,cs[i],o.len).low,ok=Math.hypot(end.x-low.x,end.y-low.y)<2;
      // 計測線を、減速の途中に置き直しても、同じ所が始まりになる（前の周までさかのぼる）
      const m=(b.m+low.m)/2,p=pick(q.p,'m',m-3),z=pick(q.p,'m',m+3),l=Math.hypot(z.x-p.x,z.y-p.y),u=-(z.y-p.y)/l*12,v=(z.x-p.x)/l*12,G=(x,y)=>[o.lo0+x/o.kx,o.la0+y/o.ky],mid=pick(q.p,'m',m),o2=build(r.log,{...C,cln:[G(mid.x-u,mid.y-v),G(mid.x+u,mid.y+v)]}),c2=corners(o2),b2=brakesOf(o2,o2.laps[1],c2)[0];
      // 続くコーナーが同じ減速を指すときは、あとのほうだけ
      const two=brakesOf(o,o.laps[0],[cs[i],{...cs[i]}]),sec=brakesOf(o,o.laps[1],[{...cs[i],sec:1}]);return {same,ok,auto:o2.auto,back:b2&&b2.m<0,near:b2?Math.round(Math.hypot(b2.x-b.x,b2.y-b.y)):null,two:two.map(x=>!!x),sec}}""")
    assert R != 'なし', R; near = R.pop('near'); eq(R, {'same': True, 'ok': True, 'auto': False, 'back': True, 'two': [False, True], 'sec': [None]}); assert near is not None and near < 12, near
    # Log Diff：全体でもコーナーでも描け、位置の粗いログでは出さない
    g = log_diff(e); g.click('#done'); g.wait_for_timeout(400); [(g.locator('.hd').nth(i).click(), g.wait_for_timeout(250)) for i in range(g.locator('.hd').count())]
    g = log_player(e, log='new.rcz'); g.click('#done'); g.wait_for_timeout(300); assert not g.is_visible('#brkB')


@test
def コーナーの最速の場面へ飛べる(e):
    g = log_player(e); g.click('#done'); g.wait_for_timeout(300); C = g.locator('#cnr button[data-c]'); cur = lambda: int(re.search(r'\d+', g.locator('#laps button.on').inner_text()).group()); eq(g.get_attribute('[data-bst="0"]', 'aria-pressed'), 'true')
    eq(C.nth(1).locator('small').count(), 0); g.click('[data-bst="1"]'); n = C.count(); W = [C.nth(i).locator('small').inner_text() for i in range(n)]; B = [int(w.split('周')[0]) for w in W]
    # 自分で計算した答えと比べる：どの周よりも速い
    for i in range(n):
        g.locator('#laps button').nth((B[i] + 1) % C.count() % 5).click(); g.wait_for_timeout(120); C.nth(i).click(); g.wait_for_timeout(200); eq(cur(), B[i], f'{i + 1}コーナーが一番速い周へ'); eq(C.nth(i).get_attribute('aria-pressed'), 'true')
    R = g.evaluate("async()=>{const r=openRec(await dbGet('log')),o=build(r.log,courses.resolve(r.log).crs);return corners(o).map(c=>o.laps.map(q=>q.T>o.best.T*1.1?99:pick(q.p,'m',c.b).t-pick(q.p,'m',c.a).t))}")
    for i, r in enumerate(R): eq(r.index(min(r)) + 1, B[i]); assert abs(min(r) - float(W[i].split(' ')[1])) < .006
    g.reload(); g.wait_for_timeout(800); eq(g.get_attribute('[data-bst="1"]', 'aria-pressed'), 'true', '選んだほうを覚えている'); g.click('[data-bst="0"]'); g.locator('#laps button').nth(1).click(); g.wait_for_timeout(120); C.nth(1).click(); g.wait_for_timeout(200); eq(cur(), 2, 'この周へ')
    # 動画に映っていない周は選ばない
    eq(g.evaluate("async()=>{const r=openRec(await dbGet('log')),o=build(r.log,courses.resolve(r.log).crs),c=corners(o)[0],n=spotBest(o,c).n,q=o.laps[n-1];return spotBest(o,c,0,q.s).n<n&&spotBest(o,c,-q.e).n>n||n===1||n===o.laps.length}"), True)
    eq(g.evaluate("async()=>{const r=openRec(await dbGet('log')),o=build(r.log,courses.resolve(r.log).crs),c=corners(o)[0],q=o.laps.find(q=>q!==o.best);q.T=o.best.T*1.3;q.p.forEach(p=>{p.t/=9});const d={...c,a:100,b:200};return [spotBest(o,d).n,secBest(o,d).n].includes(q.n)}"), False, 'ピットを通った周などは選ばない')
    # Dual Player：片側を「区間ごとの最速」にする
    d = dual(e); lap_to(d, 'A', 4); a0 = d.inner_text('#sA .pk'); d.click('#sB .pk'); d.click('#plL .bs'); d.wait_for_timeout(300); s = d.locator('#segs button:not(.addM)'); best = TRUE['new'].index(min(TRUE['new'])) + 1; pk = lambda k='B': d.inner_text(f'#s{k} .pk'); assert '最速' in pk() and f' {best}周' in pk(), pk()
    R = d.evaluate("async()=>{const a=openRec(await dbGet('duoA')),b=openRec(await dbGet('duoB')),c=courses.resolve(a.log).crs,A=build(a.log,c),B=build(b.log,c,A),t=(o,c)=>o.laps.map(q=>q.T>o.best.T*1.1?99:secTime(q,c));return corners(A).map(c=>[t(A,c),t(B,c)])}"); seen = set()
    for i, (x, y) in enumerate(R):
        b = s.nth(i + 1); eq(float(b.locator('b').inner_text().replace('−', '-')), round(min(y) - x[3], 2), '差は、Bの最速との差') if abs(round(min(y) - x[3], 3) * 1000 % 10 - 5) > 1 else None
        b.click(); d.wait_for_timeout(250); k = y.index(min(y)) + 1; seen.add(k); assert f' {k}周' in pk() and pk('A') == a0, (k, pk(), pk('A'), a0); v = vget(d); assert sum(TRUE['new'][:k - 1]) - .5 < v[1] - 200 < sum(TRUE['new'][:k]) + .5, (k, v)
    d.reload(); d.wait_for_timeout(1200); assert '最速' in pk(), '覚えている'
    d.select_option('#rate', '2'); d.click('[data-e=go]'); s.nth(1).click(); d.click('#play'); until(d, "document.querySelectorAll('#segs button')[2].getAttribute('aria-pressed')==='true'", '続けると、次のコーナーの最速へ', 25000); d.wait_for_timeout(300); assert f' {R[1][1].index(min(R[1][1])) + 1}周' in pk(); eq(d.inner_text('#play'), '同時停止'); d.click('#play')
    lap_to(d, 'B', 2); assert '最速' not in pk() and '2周' in pk(), '周を選ぶと元に戻る'


@test
def 動画だけのメモは時刻で残り同期すると場所になる(e):
    g = e.page('log.html'); g.click('#vph button'); g.fill('#url', 'https://youtu.be/abcdefghijk?t=100'); g.click('#done'); g.wait_for_timeout(900); v = lambda: g.frame_locator('#vid iframe').locator('#o').evaluate('()=>{tick();return t}'); [g.click('[data-s="5"]') for _ in range(6)]; g.wait_for_timeout(600)
    MEMO(g, 'ふらついた'); m = g.evaluate('memoAll()[0]'); eq(m['vid'], 'abcdefghijk'); assert abs(m['t'] - 130) < 1 and 'c' not in m, m; b = g.locator('#cnr button:not(.addM)', has_text='✎'); [g.click('[data-s="-5"]') for _ in range(6)]; g.wait_for_timeout(600); b.click(); g.wait_for_timeout(500); assert abs(v() - m['t'] + 2) < 1, v()
    g.click('.tools [data-open]'); g.set_input_files('#fCrs', ALL); g.set_input_files('#fLog', F('old.bon4')); g.wait_for_timeout(900); g.click('#done'); [g.click('[data-s="-5"]') for _ in range(5)]; g.click('[data-s="-1"]'); g.click('[data-s="-1"]'); g.click('[data-s="-1"]'); g.wait_for_timeout(600); g.click('#syncGo'); g.wait_for_timeout(500)
    m = g.evaluate('memoAll()[0]'); assert len(m['c']) == 2 and m['lap'] == 1, m; eq(b.count(), 1); b.click(); g.wait_for_timeout(500); assert 120 < v() < 132, v()
    # 書き出して、別の端末へ
    g.goto(e.url + 'garage.html'); g.wait_for_timeout(800); g.click('#exp'); g.wait_for_selector('#outF', state='visible')
    with g.expect_download() as d: g.click('#outF')
    f = D / 'memo.garage'; d.value.save_as(f); h = garage(e, n=0); h.set_input_files('#fAny', str(f)); until(h, "document.querySelectorAll('.run').length>0", ms=20000); h.wait_for_timeout(400); eq(h.evaluate('memoAll()'), [m])


@test
def Dualでコーナーを繰り返す(e):
    g = dual(e); lap_to(g, 'A', 4); lap_to(g, 'B', 3); g.select_option('#rate', '2'); g.click('[data-e=loop]'); g.locator('#segs button').nth(1).click(); g.wait_for_timeout(300); eq(g.inner_text('#play'), '同時停止', '押すとすぐ始まる'); L = []
    for _ in range(80): g.wait_for_timeout(150); L.append(vget(g))
    back = [i for i in range(1, 80) if L[i][0] < L[i - 1][0] - 1]; assert back, L; assert all(abs((L[-1][k] - min(x[k] for x in L))) < 30 for k in (0, 1)); eq(g.inner_text('#play'), '同時停止')
    g.click('#play'); g.wait_for_timeout(1200); eq(g.inner_text('#play'), '同時再生', '止めたら、また始まらない'); g.click('[data-e=stop]')


@test
def Dualはコーナーの先まで続けられる(e):
    g = dual(e); lap_to(g, 'A', 4); lap_to(g, 'B', 3); g.select_option('#rate', '2'); g.click('[data-e=go]'); C = g.locator('#segs button'); C.nth(4).click(); g.wait_for_timeout(700); x = vget(g); eq(g.inner_text('#play'), '同時再生', '止まっていれば、止まったまま移る')
    g.click('#play'); until(g, "document.querySelectorAll('#segs button')[5].getAttribute('aria-pressed')==='true'", '次のコーナーへ移る', 20000); eq(g.inner_text('#play'), '同時停止'); eq(g.inner_text('#gapT').split('（')[0], '4コーナーの頭からの差')
    C.nth(6).click(); g.wait_for_timeout(500); eq(g.inner_text('#play'), '同時停止', '再生中なら、再生のまま移る'); until(g, "document.querySelector('#play').textContent==='同時再生'", '周の終わりで止まる', 30000); g.wait_for_timeout(300)
    y = vget(g); assert abs(y[0] - 100 - sum(TRUE['old'][:4])) < .3 and abs(y[1] - 200 - sum(TRUE['new'][:3])) < .3, y; g.reload(); g.wait_for_timeout(900); eq(g.get_attribute('[data-e=go]', 'aria-pressed'), 'true')


@test
def LogDiffのコーナーから動画で見られる(e):
    g = dual(e); g.goto(e.url + 'day.html'); g.wait_for_timeout(400); g.evaluate("localStorage.setItem('digestAuto','0')"); g.click('#empty button'); g.set_input_files('#fNow', F('old.bon4')); g.wait_for_timeout(900); g.click('#done')
    h = g.locator('.hd').first; n = h.locator('b').inner_text(); t = [g.inner_text('#pk' + k).split()[1] for k in 'AB']; h.click(); g.wait_for_timeout(300); g.click('text=動画で見る'); g.wait_for_url('**/dual.html'); g.wait_for_timeout(1300)
    assert t[0] in g.inner_text('#sA .pk') and t[1] in g.inner_text('#sB .pk'), t; eq(g.locator('.vid iframe').count(), 2, '同じ走行なら、同じ動画を2つ出す'); assert g.get_attribute('[data-e=loop]', 'aria-pressed') == 'true'; assert n in g.inner_text('#segs [aria-pressed=true]') and n in g.inner_text('#msg')
    g = log_diff(e, past=None, now='new.bon4'); g.click('#done'); g.locator('.hd').first.click(); g.wait_for_timeout(200); eq(g.locator('text=動画で見る').count(), 0, '動画がなければ出さない')


@test
def Dualはグラフをなぞると同じ場所に移る(e):
    g = dual(e); lap_to(g, 'A', 4); lap_to(g, 'B', 1); g.click('[data-mt=rpm]'); q = g.locator('#ch').bounding_box(); g.mouse.move(q['x'] + 100, q['y'] + 50); g.mouse.down(); g.mouse.move(q['x'] + 500, q['y'] + 50, steps=4); g.mouse.up(); g.wait_for_timeout(800)
    a, b = vget(g); a -= 100 + sum(TRUE['old'][:3]); b -= 200; gap = float(g.inner_text('#gap').replace('−', '-').replace('秒', '')); assert gap > .5 and abs(b - a - gap) < .1, (a, b, gap)
    g.click('#resync'); g.wait_for_timeout(400); assert g.inner_text('#rB') != '–'


@test
def Dualはログのない動画とも比べられる(e):
    g = dual(e, b_log=False); lap_to(g, 'A', 4)
    for t in (50, 95.5, 144): vset(g, 'B', t); g.click('#sB .adj .pri'); g.wait_for_timeout(150)
    eq(g.locator('#sB .mks button').count(), 3); lap_to(g, 'B', 2); a, b = vget(g); assert abs(b - 95.5) < .05, b
    assert 'L2 48.50' in g.inner_text('#sB .pk'); assert abs(float(g.inner_text('#gap').replace('−', '-').replace('秒', '')) - (48.5 - TRUE['old'][3])) < .03
    h = g.locator('#segs button').nth(2); h.click(); g.wait_for_timeout(700); c, d = vget(g); assert abs((c - a) - (d - b)) < .06 and c - a > 1, '相手と同じ経過時間の所から'
    g.goto(e.url + 'diff.html'); g.evaluate("localStorage.setItem('urlB','https://youtu.be/ABCDEFGHIJK')"); g.reload(); g.wait_for_timeout(500); eq(g.locator('#listB li').count(), 3, 'Diff Playerと共通')


@test
def Dualはログを選ぶと同期した動画も入る(e):
    g = log_player(e); g.fill('#url', 'https://youtu.be/abcdefghijk'); g.click('#done'); g.wait_for_timeout(700); g.click('#syncGo')
    g.goto(e.url + 'dual.html'); g.wait_for_timeout(500); g.click('#ctl [data-open]'); g.wait_for_timeout(300); q = lambda k, i: g.locator('#dS section').nth(k).locator(i)
    q(1, 'input[type=text]').fill('https://youtu.be/ZZZZZZZZZZZ'); q(1, 'input[type=text]').blur(); g.wait_for_timeout(300)
    for k in (0, 1): q(k, 'select').select_option('log'); g.wait_for_timeout(700); eq(q(k, 'input[type=text]').input_value(), 'https://youtu.be/abcdefghijk'); assert '動画も入れました' in q(k, '.st').inner_text()
    g.click('#done'); g.wait_for_timeout(700); eq((g.locator('iframe').count(), g.locator('.adj:visible').count()), (2, 0), '同期のやり直しはいらない')
    g.click('#ctl [data-open]'); q(0, 'input[type=file]').set_input_files(F('new.bon4')); g.wait_for_timeout(700); eq(q(0, 'input[type=text]').input_value(), 'https://youtu.be/abcdefghijk', '同期したことがないログなら動画は変えない')


@test
def Dualは同じ走行の周どうしを比べられる(e):
    g = e.page('dual.html', w=834, h=1130); g.click('#ctl [data-open]'); q = lambda k, i: g.locator('#dS section').nth(k).locator(i)
    q(0, 'input[type=file]').set_input_files(F('old.bon4')); g.wait_for_timeout(600); q(0, 'input[type=text]').fill('https://youtu.be/abcdefghijk'); q(0, 'input[type=text]').blur(); g.wait_for_timeout(300); q(1, 'button').click(); g.wait_for_timeout(700)
    g.click('#done'); g.wait_for_timeout(800); eq(g.locator('.adj:visible').count(), 2); vset(g, 'A', 100); g.select_option('#sA .adj select', '1'); g.click('#sA .adj .pri'); g.wait_for_timeout(300)
    eq(g.locator('.adj:visible').count(), 0, '同期は片側だけでよい'); lap_to(g, 'A', 4); lap_to(g, 'B', 3); a, b = vget(g); assert abs(a - b - TRUE['old'][2]) < .1, (a, b)
    # ログのない動画でも、記録は両側で共通
    g.click('#ctl [data-open]'); q(0, 'select').select_option('-'); g.wait_for_timeout(400); q(1, 'button').click(); g.wait_for_timeout(500); g.click('#done'); g.wait_for_timeout(500)
    for k, t in (('A', 50), ('B', 95.5), ('A', 144)): vset(g, k, t); g.click(f'#s{k} .adj .pri'); g.wait_for_timeout(200)
    eq([g.locator(f'#s{k} .mks button').count() for k in 'AB'], [3, 3]); lap_to(g, 'A', 1); lap_to(g, 'B', 2); a, b = vget(g); assert abs(a - 50) < .05 and abs(b - 95.5) < .05, (a, b)


@test
def Dualは横画面で再生ボタンまで1画面に収まる(e):
    g = dual(e)
    for w, h in ((1080, 718), (1194, 744), (1366, 934), (1024, 650)):
        g.set_viewport_size({'width': w, 'height': h}); g.wait_for_timeout(300); r = lambda q: g.locator(q).bounding_box()
        p, v = r('#play'), r('#sA .vid'); assert p['y'] + p['height'] <= h, (w, h, p); assert v['width'] > w * .47 and v['height'] > h * .38, (w, h, v); assert r('#ch')['height'] >= 100
        assert p['height'] < 60, (w, h, p) # 案内の文が細くつぶれて、ボタンが縦に伸びない


@test
def Dualはアクセルのないログでもグラフが出る(e):
    # 切り替えボタンが消えても、グラフの枠がつぶれない
    for w, h in ((1080, 760), (1194, 800), (834, 1100), (393, 790)):
        g = e.page('dual.html', w=w, h=h); g.click('#ctl [data-open]'); g.locator('#dS input[type=file]').first.set_input_files(F('old.bon4')); g.wait_for_timeout(700); g.locator('#dS select').nth(1).select_option('duoA'); g.wait_for_timeout(500); g.click('#done'); g.wait_for_timeout(300)
        assert not g.is_visible('.ms'); b = g.locator('#ch').bounding_box(); assert b['height'] > 100, (w, b); assert g.evaluate("()=>{const c=document.querySelector('#ch');return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v)}"), w


@test
def Dualは動画がなくてもログだけで動く(e):
    g = e.page('dual.html', w=1194, h=800); g.click('#ctl [data-open]'); g.locator('#dS input[type=file]').first.set_input_files(F('old.bon4')); g.wait_for_timeout(700)
    g.locator('#dS select').nth(1).select_option('duoA'); g.wait_for_timeout(700); g.click('#done'); assert g.inner_text('#sA .pk')[-12:] != g.inner_text('#sB .pk')[-12:], '同じログなら別の周を選ぶ'
    g.click('#play'); g.wait_for_timeout(1200); assert float(g.inner_text('#eA')) > .8; g.click('#play'); eq(g.evaluate('document.documentElement.scrollWidth-innerWidth'), 0)


# ===== Log Garage =====
def garage(e, *f, files=ALL, n=None):
    g = e.page('garage.html'); g.set_input_files('#fAny', files + F(*f)); until(g, "!document.querySelector('#msg').hidden&&!/読み込んでいます/.test(document.querySelector('#msg').textContent)", ms=20000); g.wait_for_timeout(200)
    if n is not None: eq(g.locator('.run').count(), n)
    return g


run_best = lambda g: [t.replace('★ ', '') for t in g.locator('.run b').all_inner_texts()]


@test
def Garageはコースごとに分けて自己ベストを出す(e):
    g = garage(e, 'old.bon4', 'new.bon4', 'long.bon4', 'away.bon4', n=4); eq(g.locator('.crs').count(), 3, '同じ場所でもレイアウトが違えば別のコース')
    c = g.locator('.crs').filter(has_text='short').filter(has_text='2030/5/1'); eq(c.locator('.run').count(), 2); close_to([float(t.replace('★ ', '')) for t in c.locator('.run b').all_inner_texts()], [min(TRUE['new']), min(TRUE['old'])])
    c.locator('header button').click(); g.fill('#nmI', 'テストコース'); g.click('#nmOk'); g.reload(); g.wait_for_timeout(600); assert 'テストコース' in g.inner_text('#list')
    r = g.locator('.run').first; r.click(); g.click('#runDel'); eq(g.locator('.run').count(), 4); g.click('#runDel'); g.wait_for_timeout(300); eq(g.locator('.run').count(), 3)


@test
def Garageは同じ走行を二重に入れない(e):
    g = garage(e, 'pc.bnx4', n=2); g.set_input_files('#fAny', F('new.bon4', 'old.bon4')); until(g, "/すでに/.test(document.querySelector('#msg').textContent)"); g.wait_for_timeout(200); eq(g.locator('.run').count(), 2)
    g.set_input_files('#fAny', F('new.rcz')); until(g, "/足りなかった/.test(document.querySelector('#msg').textContent)"); g.wait_for_timeout(200); eq(g.locator('.run').count(), 2); assert 'アクセル・回転数' in g.locator('.run').first.inner_text()
    g = garage(e, 'new.rcz', n=1); g.set_input_files('#fAny', F('new.bon4')); until(g, "/足りなかった/.test(document.querySelector('#msg').textContent)"); g.wait_for_timeout(200); eq(g.locator('.run').count(), 1); close_to([float(run_best(g)[0].split(':')[-1])], [min(TRUE['new'])])


@test
def Garageに車を入れて車ごとに自己ベストを出す(e):
    g = garage(e, 'old.bon4', 'new.bon4', 'long.bon4', n=3); assert '3本' in g.inner_text('#noCar'); g.click('#noCarB'); r = g.locator('#carL .car'); eq(r.count(), 3)
    r.nth(0).locator('select').select_option('+'); r.nth(0).locator('input').fill('GRカート'); r.nth(0).locator('input').press('Enter'); assert 'GRカート' in r.nth(2).inner_text()
    r.nth(1).locator('select').select_option('+'); r.nth(1).locator('input').fill('S2000'); g.click('#carOk'); g.wait_for_timeout(400); assert '1本' in g.inner_text('#noCar')
    c = g.locator('.crs').filter(has_text='short'); eq(c.locator('.run').count(), 1); assert '2030/5/1' in c.inner_text()
    c.locator('.cars button', has_text='未設定').click(); g.wait_for_timeout(200); assert '2030/4/1' in c.locator('.run').inner_text(); c.locator('.run').click()
    eq(g.locator('[aria-label=車] option').all_inner_texts(), ['未設定', 'S2000', 'GRカート', '自由に入力…']); g.select_option('[aria-label=車]', '+'); g.fill('[aria-label=車を入力]', 'Ｎ35'); g.click('#runOk'); g.wait_for_timeout(400); assert not g.is_visible('#noCar')
    g.reload(); g.wait_for_timeout(600); eq(sorted(g.evaluate('garage.list().then(l=>l.map(m=>m.car))')), sorted(['S2000', 'GRカート', 'Ｎ35']))
    g.locator('.run', has_text='2030/6/1').click(); g.select_option('[aria-label=車]', '+'); g.fill('[aria-label=車を入力]', 'n35'); g.click('#runOk'); g.wait_for_timeout(400); eq(sorted(g.evaluate('garage.list().then(l=>l.map(m=>m.car))')), ['S2000', 'Ｎ35', 'Ｎ35'], '表記ゆれは同じ車にする')
    g.click('#exp'); g.wait_for_selector('#outF', state='visible')
    with g.expect_download() as d: g.click('#outF')
    p = D / 'car.garage'; d.value.save_as(p); h = garage(e, 'old.bon4', n=1); h.set_input_files('#fAny', str(p)); until(h, "/2本を追加/.test(document.querySelector('#msg').textContent)", ms=20000); eq(h.evaluate('garage.list().then(l=>l.filter(m=>!m.car).length)'), 0)


@test
def Garageは動画だけの走行も入り開ける(e):
    g = two(e); g.click('#addA'); g.click('[data-k=A][data-d="1"]'); g.wait_for_timeout(300); g.click('#addA'); g.click('[data-k=A][data-d="5"]') if g.locator('[data-k=A][data-d="5"]').count() else [g.click('[data-k=A][data-d="1"]') for _ in range(2)]; g.wait_for_timeout(500); g.click('#addA'); g.goto(e.url + 'garage.html'); g.wait_for_timeout(600)
    eq(g.locator('.run').count(), 1, '基準点を付けた動画だけが入る'); t = g.inner_text('.crs'); assert 'コース未設定' in t and '題名 SLOW_______' in t and '基準点 3個' in t, t
    g.click('.run'); g.select_option('[aria-label=コース]', '+'); g.fill('[aria-label=コースを入力]', 'APG'); g.fill('[aria-label=走った日]', '2030-05-01'); g.click('#runOk'); g.wait_for_timeout(300); t = g.inner_text('.crs'); assert 'APG' in t and '2030/5/1' in t and '★' not in t, '人の動画かもしれないので自己ベストにしない'
    g.click('.run'); g.select_option('[aria-label=ドライバー]', 'c:自分'); g.click('#runOk'); g.wait_for_timeout(300); assert '★' in g.inner_text('.run') and '自己ベスト' in g.inner_text('.crs')
    g.click('#plus'); g.click('#addU'); g.fill('[aria-label=YouTubeのURL]', 'あいう'); g.click('#runOk'); assert '読み取れません' in g.inner_text('#runE'); g.fill('[aria-label=YouTubeのURL]', 'https://youtu.be/SLOW_______'); g.click('#runOk'); assert 'すでに' in g.inner_text('#runE')
    g.fill('[aria-label=YouTubeのURL]', 'https://www.youtube.com/watch?v=abcdefghijk&t=5'); g.select_option('[aria-label=コース]', 'c:APG'); g.click('#runOk'); g.wait_for_timeout(500); eq(g.locator('.run').count(), 2); assert '問い合わせた題名' in g.inner_text('#list')
    g.locator('.run', has_text='問い合わせた').click(); eq(g.locator('#runB button').count(), 5, 'ログがないので動画の行き先だけ'); g.click('#runB [aria-label="Diff Player B"]'); g.wait_for_timeout(900); assert 'abcdefghijk' in g.get_attribute('#plB iframe', 'src')
    g.goto(e.url + 'garage.html'); g.wait_for_timeout(500); g.locator('.run', has_text='SLOW').click(); g.click('#runB [aria-label="Dual Player A"]'); g.wait_for_timeout(900); assert 'SLOW_______' in g.get_attribute('#sA iframe', 'src')
    g.goto(e.url + 'garage.html'); g.wait_for_timeout(500); g.click('#exp'); g.wait_for_selector('#outF', state='visible'); assert '走行 2本' in g.inner_text('#outT')
    with g.expect_download() as d: g.click('#outF')
    p = D / 'v.garage'; d.value.save_as(p); g.wait_for_timeout(300); g.click('#outX'); assert not g.is_visible('#need')
    # 別の端末に足す。情報は後から直したほう、基準点も新しいほうが残る
    h = e.page('garage.html'); h.evaluate("()=>{videos.set('abcdefghijk',{t:'直した題名',crs:'',car:'',drv:'',date:'',at:1,ed:Date.now()+9e6,mk:0});LS.set('marks_SLOW_______','[1]');videos.set('SLOW_______',{t:'古い',at:1,ed:1,mk:1})}"); h.reload(); h.wait_for_timeout(400)
    h.set_input_files('#fAny', str(p)); until(h, "!document.querySelector('#msg').hidden&&!/読み込んでいます/.test(document.querySelector('#msg').textContent)"); h.wait_for_timeout(300); t = h.inner_text('#list'); assert '直した題名' in t and '題名 SLOW' in t and '基準点 3個' in t and '自分' in t, t
    h.locator('.run', has_text='SLOW').click(); h.click('#runDel'); h.click('#runDel'); h.wait_for_timeout(300); h.reload(); h.wait_for_timeout(500); eq(h.locator('.run').count(), 1); eq(h.evaluate("LS.get('marks_SLOW_______')"), None)


@test
def Garageは1つの走行にログと動画を付けられる(e):
    g = garage(e, 'old.bon4', 'new.bon4', n=2); g.evaluate("()=>{for(const [i,t] of [['aaaaaaaaaaa','動画その1'],['bbbbbbbbbbb','動画その2']]){LS.set('marks_'+i,'[1,40,78]');videos.set(i,{t,car:'S2000',drv:'自分',at:1,ed:1,mk:1})}}"); g.reload(); g.wait_for_timeout(600); eq(g.evaluate("document.querySelectorAll('.run').length+[...document.querySelectorAll('.cars button[aria-pressed=false]')].length"), 4)
    # ログの側から動画を選ぶ → 1本にまとまり、動画に付けた車とドライバーも引き継ぐ
    g.locator('.run', has_text='2030/5/1').click(); eq(g.locator('#runB button').count(), 6); g.select_option('[aria-label=動画]', 'aaaaaaaaaaa'); g.click('#runOk'); g.wait_for_timeout(400); assert '動画その1' not in g.inner_text('#list')
    t = g.locator('.run', has_text='2030/5/1').inner_text(); assert 'ログ＋動画' in t and '自分' in t, t
    # 動画の側からログを選んでも同じ
    g.locator('.run', has_text='動画その2').click(); g.select_option('[aria-label=走行ログ]', index=1); assert not g.is_visible('[aria-label=コース]'); g.click('#runOk'); g.wait_for_timeout(400); eq(g.locator('.crs').count(), 1); eq(g.locator('.run', has_text='ログ＋動画').count(), 2); eq(g.locator('.run').count(), 2)
    g.locator('.run', has_text='2030/5/1').click(); eq(g.locator('#runB button').count(), 8); g.click('#runB [aria-label="Diff Player A"]'); g.wait_for_timeout(700); assert 'aaaaaaaaaaa' in g.get_attribute('#plA iframe', 'src')
    g.goto(e.url + 'garage.html'); g.wait_for_timeout(500); g.locator('.run', has_text='2030/5/1').click(); g.click('#runB [aria-label="Log Player 開く"]'); g.wait_for_timeout(900); assert 'aaaaaaaaaaa' in g.get_attribute('iframe', 'src')
    # 書き出しても組のまま
    g.goto(e.url + 'garage.html'); g.wait_for_timeout(500); g.click('#exp'); g.wait_for_selector('#outF', state='visible')
    with g.expect_download() as d: g.click('#outF')
    p = D / 'pair.garage'; d.value.save_as(p); h = e.page('garage.html'); h.set_input_files('#fAny', str(p)); until(h, "/2本を追加/.test(document.querySelector('#msg').textContent)", ms=20000); h.wait_for_timeout(300); eq(h.locator('.run', has_text='ログ＋動画').count(), 2); eq(h.locator('.run').count(), 2)
    # 動画を外すと、動画だけの走行に戻る。URLを直接入れて付けることもできる
    h.locator('.run', has_text='2030/5/1').click(); h.select_option('[aria-label=動画]', ''); h.click('#runOk'); h.wait_for_timeout(400); eq(h.locator('.run').count(), 3)
    h.locator('.run', has_text='2030/5/1').click(); h.select_option('[aria-label=動画]', '+'); h.fill('[aria-label=YouTubeのURL]', 'https://youtu.be/ccccccccccc'); h.click('#runOk'); h.wait_for_timeout(400); eq(h.locator('.run', has_text='ログ＋動画').count(), 2)


@test
def どのページでも保存済みの走行から選べる(e):
    g = e.page('log.html'); g.click('#vph button'); g.wait_for_timeout(300); assert not g.is_visible('#sLog'), '保存した走行がなければ出さない'
    g = garage(e, 'old.bon4', 'new.bon4', 'long.bon4', n=3); pick = lambda s, t: g.select_option(s, value=g.evaluate("([s,t])=>[...document.querySelectorAll(s+' option')].find(o=>o.textContent.includes(t)).value", [s, t])); best = {k: f'{min(TRUE[k]):.2f}' for k in ('old', 'new')}
    i = g.evaluate("t=>garage.list().then(l=>l.find(m=>m.best.toFixed(2)===t).id)", run_best(g)[run_best(g).index(best['old'])]); g.evaluate("i=>{LS.set('sync_abcdefghijk_'+i,'100');LS.set('logVid_'+i,'abcdefghijk');LS.set('marks_abcdefghijk','[100,150,200]');videos.keep('abcdefghijk');return garage.setInfo(i,{car:'S2000',drv:'Bさん'})}", i)
    # Log Player：動画が付いていれば一緒に開き、付いていなければ前の動画を残さない
    g.goto(e.url + 'log.html'); g.click('#vph button'); g.wait_for_selector('#sLog', state='visible'); eq(g.locator('#sLog option').count(), 4); assert 'Bさん' in g.inner_text('#sLog') and 'S2000' in g.inner_text('#sLog'); pick('#sLog', best['old']); g.wait_for_timeout(600); g.click('#done'); g.wait_for_timeout(300)
    eq(g.locator('#vid iframe').count(), 1); assert g.is_visible('#cnr'), '同期もそのまま'; eq(g.locator('#laps button').count(), len(TRUE['old']))
    g.click('.tools [data-open]'); g.wait_for_timeout(300); pick('#sLog', best['new']); g.wait_for_timeout(600); eq(g.input_value('#url'), ''); g.click('#done'); eq(g.locator('#vid iframe').count(), 0); g.reload(); g.wait_for_timeout(700); eq(g.locator('#laps button').count(), len(TRUE['new']))
    g.click('.tools [data-open]'); g.wait_for_timeout(300); g.fill('#url', 'https://youtu.be/ABCDEFGHIJK'); g.dispatch_event('#url', 'change'); pick('#sLog', best['old']); g.wait_for_timeout(600); assert 'ABCDEFGHIJK' in g.input_value('#url'), '入れたばかりのURLは消さない'; g.click('#done'); g.wait_for_timeout(300); eq(g.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('pair_')&&LS.get(k)==='ABCDEFGHIJK').map(k=>k.slice(5))"), [i], '前に開いていた走行には、動画を付けない')
    # Log Diff：今日と過去。まとめは勝手に開かない
    g.goto(e.url + 'day.html#load'); g.wait_for_selector('#gNow', state='visible'); pick('#gNow', best['new']); until(g, "document.querySelector('#sNow').textContent.includes('ベスト')"); pick('#gPast', best['old']); until(g, "document.querySelector('#sPast').textContent.includes('ベスト')"); g.click('#done'); g.wait_for_timeout(400); eq(g.locator('#dig').count(), 0); assert best['new'] in g.inner_text('#pkA') + g.inner_text('#pkB') and best['old'] in g.inner_text('#pkA') + g.inner_text('#pkB')
    # Diff Player：動画の付いた走行だけ
    g.goto(e.url + 'diff.html'); g.click('#compactOff'); g.wait_for_selector('#srcA', state='visible'); eq(g.locator('#srcA option').count(), 2, '動画の付いた走行だけ'); pick('#srcA', 'Bさん'); g.wait_for_timeout(1000); eq(g.locator('#listA li').count(), len(TRUE['old']) + 1, '同期した動画は、計測線が基準点'); g.click('#swpA'); eq(g.locator('#listA li').count(), 3, '手で付けた分も残る'); assert 'abcdefghijk' in g.input_value('#urlA')
    g.goto(e.url + 'dual.html'); g.click('#ctl [data-open]'); g.wait_for_timeout(500); assert 'Bさん' in g.locator('#dS select').first.inner_text()


@test
def 何人かの走りが入ったログを周で分ける(e):
    b, T = fake.bon4(fake.SHORT, [9, 9.6, 9.3, 8, 10, 9.8, 8.2, 9.5, 9.1], (2030, 8, 1, 1), stops={2: 15, 4: 60, 7: 45}); rc, _ = fake.racechrono(b); p, z = D / 'team.bon4', D / 'team.rcz'; p.write_bytes(b); z.write_bytes(rc)
    g = garage(e, n=0); g.set_input_files('#fAny', [str(p), str(z)]); until(g, "document.querySelectorAll('.run').length===1&&/アクセル/.test(document.querySelector('.run').textContent)", ms=20000); L = lambda: g.evaluate("garage.list().then(l=>l.map(m=>({id:m.id,drv:m.drv||'',laps:m.laps,abs:m.abs,more:m.more.length,vid:garage.video(m)})))"); o = L()[0]
    g.evaluate("([id])=>{LS.set('sync_abcdefghijk_'+id,'100');LS.set('logVid_'+id,'abcdefghijk');LS.set('marks_abcdefghijk','[100]');videos.keep('abcdefghijk')}", [o['id']]); g.reload(); g.wait_for_timeout(700)
    # 40秒以上遅い周だけが、はじめから区切りになっている（2周目は、スピンで短く止まっただけ）。押すと足したり外したりできる
    g.locator('.run').first.click(); g.click('text=周で分ける'); g.wait_for_selector('#cutL .sg'); eq(g.locator('.sg').count(), 3); eq([t.split('・')[0] for t in g.locator('.sg > div:first-child').all_inner_texts()], ['1〜3周\n3周', '4〜6周\n3周', '7〜9周\n3周'])
    g.click('[data-n="7"]'); eq(g.inner_text('#cutOk'), '2本に分ける'); g.click('[data-n="7"]'); s = g.locator('.sg select'); s.nth(0).select_option(label='1人目'); s.nth(1).select_option(label='自分'); g.click('[data-n="5"]'); g.click('[data-n="5"]'); eq(g.locator('.sg select').nth(1).input_value(), 'c:自分', '区切りを変えても、選んだ人は残る'); g.click('#cutOk'); until(g, "document.querySelectorAll('.run').length===3")
    q = L(); eq([m['drv'] for m in q], ['1人目', '自分', '3人目']); [close_to(m['laps'], T[i * 3:i * 3 + 3], .06) for i, m in enumerate(q)]; eq([m['more'] for m in q], [2, 2, 2], 'アクセルと回転数も分ける'); eq([m['vid'] for m in q], ['abcdefghijk'] * 3)
    for m in q: v = float(g.evaluate("id=>LS.get('sync_abcdefghijk_'+id)", m['id'])); assert abs(v - 100 - (m['abs'] - o['abs'])) < .05, '動画との同期も引き継ぐ'
    eq(run_best(g).count(f'{min(T[3:6]):.2f}'), 1); assert f'{min(T[3:6]):.2f}' in g.inner_text('.pb'), '自己ベストは自分の周だけ'
    # 元のログをもう一度入れても増えない。書き出しても分かれたまま。元の1本を持つ端末に入れると、入れ替わる
    g.set_input_files('#fAny', str(p)); until(g, "/すでに入っています/.test(document.querySelector('#msg').textContent)"); eq(len(L()), 3)
    g.click('#exp'); g.wait_for_selector('#outF', state='visible')
    with g.expect_download() as d: g.click('#outF')
    f = D / 'team.garage'; d.value.save_as(f); h = e.page('garage.html'); h.set_input_files('#fAny', [str(p)] + ALL); until(h, "document.querySelectorAll('.run').length===1"); h.wait_for_timeout(500); h.set_input_files('#fAny', str(f)); until(h, "document.querySelectorAll('.run').length===3", ms=20000); eq(h.evaluate("garage.list().then(l=>l.map(m=>m.drv))"), ['1人目', '自分', '3人目'])


@test
def 分けた走行を元に戻せる(e):
    b, T = fake.bon4(fake.SHORT, [9, 9.6, 9.3, 9.2, 10, 9.8], (2030, 8, 2, 1)); p = D / 'pair.bon4'; p.write_bytes(b); g = garage(e, n=0); g.set_input_files('#fAny', str(p)); until(g, "document.querySelectorAll('.run').length===1"); W = "garage.list().then(l=>l.map(({wx,...m})=>JSON.stringify(m,Object.keys(m).sort())))"; a = g.evaluate(W) # 天気は、あとから自動で入るので比べない
    g.locator('.run').first.click(); g.click('text=周で分ける'); g.wait_for_selector('#cutL .sg'); eq(g.locator('.sg').count(), 1, '止まっていなければ、分けていない状態から'); g.click('#cutOk'); assert g.is_visible('#cutD'); g.click('[data-n="4"]'); g.click('#cutOk'); until(g, "document.querySelectorAll('.run').length===2")
    g.click('#msg button'); until(g, "document.querySelectorAll('.run').length===1"); c = g.evaluate(W); assert a == c, [x for x in zip(a, c)]
    z = D / 'only.rcz'; z.write_bytes(fake.racechrono(b, hz=20)[0]); g = garage(e, n=0); g.set_input_files('#fAny', str(z)); until(g, "document.querySelectorAll('.run').length===1", ms=15000); g.locator('.run').first.click(); g.click('text=周で分ける'); g.wait_for_selector('#cutL .sg'); g.click('[data-n="3"]'); g.click('#cutOk'); until(g, "document.querySelectorAll('.run').length===2")
    q = g.evaluate("garage.list().then(l=>l.map(m=>m.laps))"); close_to(q[0], T[:2], .1); close_to(q[1], T[2:], .1); g.set_input_files('#fAny', str(z)); until(g, "/すでに入っています/.test(document.querySelector('#msg').textContent)"); eq(g.locator('.run').count(), 2, 'RaceChronoだけの走行も分けられる')


@test
def ほかのページのログがGarageに入り開ける(e):
    g = log_player(e); g.wait_for_timeout(1500); g.evaluate("k=>{localStorage.setItem('logVid_'+k,'AAAAAAAAAAA');localStorage.setItem('sync_AAAAAAAAAAA_'+k,'5.000')}", g.evaluate("dbGet('log').then(r=>parseLog(r.b).key)"))
    g.goto(e.url + 'day.html'); g.click('#empty button') if g.is_visible('#empty button') else g.click('#body [data-open]'); g.set_input_files('#fNow', F('new.bon4')); g.wait_for_timeout(2000)
    g.goto(e.url + 'garage.html'); until(g, "document.querySelectorAll('.run').length===2"); g.evaluate("()=>{LS.set('marks_AAAAAAAAAAA','[1,2]')}"); g.reload(); g.wait_for_timeout(500); eq(g.locator('.run').count(), 2, '同期した動画は同じ走行に付く'); g.locator('.run', has_text='ログ＋動画').click(); g.click('#runB [aria-label="Log Player 開く"]'); g.wait_for_timeout(900)
    assert g.url.endswith('log.html'); close_to(laps(g), [round(t, 2) for t in TRUE['old']]); assert 'AAAAAAAAAAA' in g.get_attribute('iframe', 'src')
    g.goto(e.url + 'dual.html'); g.wait_for_timeout(500); g.click('#ctl [data-open]'); g.wait_for_timeout(300); eq(g.locator('#dS select').first.locator('optgroup option').count(), 2)


@test
def まとめた走行でも動画との同期が残る(e):
    # .rcz だけで同期した走行が、Garageで .bon4 や .bnx4 と1本になっても、動画が付いたまま開ける
    def sync(g, n=2):
        g.wait_for_timeout(300); g.click('#vph button'); g.set_input_files('#fLog', F('gps20.rcz')); g.wait_for_timeout(900); g.fill('#url', 'https://youtu.be/abcdefghijk?t=50'); g.click('#done'); g.wait_for_timeout(800); g.select_option('#syncLap', str(n)); g.wait_for_timeout(300)
        t = g.frame_locator('iframe').locator('#o').evaluate('()=>{tick();return t}'); g.click('#syncGo'); g.wait_for_timeout(1500); return t
    def check(g, t, n=2):  # 同じ周の頭が、動画の同じ位置になる
        g.goto(e.url + 'garage.html'); g.wait_for_timeout(1500); r = g.locator('.run', has_text='ログ＋動画'); eq(r.count(), 1); r.click(); g.click('#runB [aria-label="Log Player 開く"]'); g.wait_for_timeout(1200); eq(g.locator('iframe').count(), 1); assert not g.is_visible('#sync')
        g.locator('#laps button').nth(n - 1).click(); g.wait_for_timeout(600); close_to([g.frame_locator('iframe').locator('#o').evaluate('()=>{tick();return t}')], [t], .15)
    for f in ('new.bon4', 'pc.bnx4'): g = garage(e, f); g.goto(e.url + 'log.html'); check(g, sync(g))
    g = e.page('log.html'); g.set_input_files('#fCrs', ALL); g.wait_for_timeout(300); t = sync(g); g.goto(e.url + 'garage.html'); g.wait_for_timeout(900); g.set_input_files('#fAny', F('new.bon4')); until(g, "/足りなかった/.test(document.querySelector('#msg').textContent)"); check(g, t)
    # すでに外れてしまった走行も戻る（番号を覚える前の状態を作る）
    g = garage(e, 'new.bon4'); g.goto(e.url + 'log.html'); t = sync(g); g.evaluate("()=>garage.busy.then(()=>garage.list()).then(async l=>{for(const m of l){delete m.alt;await garage.put(m)}for(const k of Object.keys(localStorage))if(k.startsWith('got_')||/_\\d+_/.test(k)&&!k.includes('rc_'))localStorage.removeItem(k)})"); check(g, t)


@test
def 同期の前でも古い記録でも動画が付く(e):
    # URLを入れただけ（まだ同期していない）でも、ログと一緒に開いた動画として残る。順番は問わない
    for first in ('url', 'log'):
        g = log_player(e, log=None); do = {'url': lambda: (g.fill('#url', 'https://youtu.be/abcdefghijk'), g.dispatch_event('#url', 'change'), g.wait_for_timeout(500)), 'log': lambda: (g.set_input_files('#fLog', F('new.bon4')), g.wait_for_timeout(900))}
        for k in (first, 'log' if first == 'url' else 'url'): do[k]()
        g.wait_for_timeout(900); g.goto(e.url + 'garage.html'); g.wait_for_timeout(700); g.locator('.run', has_text='ログ＋動画').click(); g.click('#runB [aria-label="Log Player 開く"]'); g.wait_for_timeout(900); eq(g.locator('iframe').count(), 1); assert g.is_visible('#sync'), 'まだ同期していないので、同期の画面が出る'
        g.click('.tools [data-open]'); g.set_input_files('#fLog', F('old.bon4')); g.wait_for_timeout(1500); g.click('#done'); g.wait_for_timeout(300); g.goto(e.url + 'garage.html'); g.wait_for_timeout(700); eq(g.locator('.run', has_text='ログ＋動画').count(), 1, '前のログの動画が残っているだけなら、次のログには付けない')
    # 以前の版で同期した動画（どの動画かの記録がない）も戻る
    g = garage(e, 'new.bon4'); g.evaluate("()=>garage.list().then(([m])=>LS.set('sync_bbbbbbbbbbb_'+m.id,'12.500'))"); g.reload(); g.wait_for_timeout(700); g.locator('.run', has_text='ログ＋動画').click(); g.click('#runB [aria-label="Log Player 開く"]'); g.wait_for_timeout(900); assert 'bbbbbbbbbbb' in g.get_attribute('iframe', 'src') and not g.is_visible('#sync')


@test
def Garageを書き出して別の端末に足せる(e):
    g = garage(e, 'old.bon4', 'new.bon4', 'new.rcz', n=2); assert '2本' in g.inner_text('#need')
    g.evaluate("()=>{LS.set('marks_BBBBBBBBBBB','[1,2]');LS.set('logUrl','x')}"); g.reload(); g.wait_for_timeout(600); g.click('#exp'); g.wait_for_selector('#outF', state='visible')
    with g.expect_download() as d: g.click('#outF')
    p = D / 'x.garage'; d.value.save_as(p); g.wait_for_timeout(300); g.click('#outX'); assert not g.is_visible('#need'); want = run_best(g)
    h = garage(e, 'long.bon4', files=[], n=1); h.set_input_files('#fAny', str(p)); until(h, "/3本を追加/.test(document.querySelector('#msg').textContent)", ms=20000); h.wait_for_timeout(300); eq(h.locator('.run').count(), 4)
    assert set(want) <= set(run_best(h)); eq(h.evaluate("LS.get('marks_BBBBBBBBBBB')"), '[1,2]'); eq(h.evaluate("LS.get('logUrl')"), None); assert 'アクセル・回転数' in h.inner_text('#list'); assert '1本' in h.inner_text('#need')
    h.set_input_files('#fAny', str(p)); until(h, "/2本はすでに/.test(document.querySelector('#msg').textContent)", ms=20000); p.write_bytes(p.read_bytes()[:3000]); h.set_input_files('#fAny', str(p)); until(h, "/壊れている/.test(document.querySelector('#msg').textContent)"); eq(h.locator('.run').count(), 4)


# ===== 全ページ =====
@test
def 圏外でも開ける(e):
    g = log_player(e, sw=True); g.wait_for_timeout(800); assert '圏外でも開けます' in g.inner_text('#offMsg'); g.context.set_offline(True)
    for p, q in (('log.html', '#laps button'), ('day.html', '.hd'), ('diff.html', '#loadA'), ('dual.html', '#sA .pk'), ('garage.html', '.run'), ('', '.crs')): g.goto(e.url + p); g.wait_for_timeout(500); assert g.locator(q).count() > 0, p


@test
def 必要なファイルがすべて圏外保存に入っている(e):
    files = set(re.findall(r"'([\w./-]+)'", re.search(r'FILES=\[(.*?)\]', (ROOT / 'sw.js').read_text())[1]))
    for p in ROOT.glob('*.html'):
        assert p.name in files, p.name
        for u in re.findall(r'(?:src|href)="([\w-]+\.\w+)"', p.read_text()): assert u in files, (p.name, u)


@test
def 広告と間違われる名前を使っていない(e):
    # 広告ブロッカーは ad・adv・banner などの名前の部品やファイルを隠すことがある
    for p in [*ROOT.glob('*.html'), *ROOT.glob('*.js')]: assert not re.match(r'(ad|ads|adv)([-_A-Z.]|$)', p.name), p.name
    for p in ROOT.glob('*.html'):
        n = re.findall(r'\b(?:id|class)="([^"$]+)"', p.read_text()); bad = [x for v in n for x in v.split() if re.match(r'(ad|ads|adv|advert\w*|sponsor\w*)([-_A-Z]|$)', x)]; eq(bad, [], p.name)


@test
def 色が全ページでそろっている(e):
    # 色は design.css の1か所だけで決め、全ページがそれを読む
    for p in ROOT.glob('*.html'): t = p.read_text(); assert '<link rel="stylesheet" href="design.css">' in t and ':root' not in t, p.name
    # A・B の色は、どのページでも A＝青、B＝赤
    g = e.page('diff.html'); C = lambda q: g.eval_on_selector(q, 'e=>getComputedStyle(e).color'); blue, red = g.evaluate("['b','acc'].map(k=>{const i=document.createElement('i');i.style.color='var(--'+k+')';document.body.append(i);const c=getComputedStyle(i).color;i.remove();return c})"); eq([C('#addA'), C('#addB')], [blue, red])


@test
def 見た目の数字は決めた目盛りだけを使う(e):
    bad = []
    for p in [*ROOT.glob('*.html'), *ROOT.glob('*.js'), ROOT / 'design.css']:
        for m in re.finditer(r"(?<![\w-])((?:padding|margin|gap|row-gap|column-gap|border-radius|font-size)(?:-(?:top|right|bottom|left))?):([^;{}'\"`]*\dpx)", p.read_text()): bad.append(f'{p.name} {m[1]}:{m[2]}')
    eq(bad, [], 'DESIGN.md の目盛りを使う')
    # 選ぶ欄と入力欄の文字が16px未満だと、iPhoneが押したときに画面を拡大する
    for n in ('index', 'garage', 'day', 'log', 'dual', 'diff'):
        g = e.page(n + '.html'); eq(g.evaluate("[...document.querySelectorAll('select,input:not([type=checkbox]):not([type=range])')].filter(x=>parseFloat(getComputedStyle(x).fontSize)<16&&!document.body.classList.contains('compact')).map(x=>x.id||x.outerHTML.slice(0,60))"), [], n)


@test
def ホーム画面から開いたとき上端の帯がある(e):
    # これがないと、iOSが画面の上端をぼかす。開いて0.4秒後に一瞬だけ帯を置き直すので、それが終わってから見る
    for p in ROOT.glob('*.html'):
        g = e.page(p.name, init="Object.defineProperty(navigator,'standalone',{get:()=>true})"); g.wait_for_timeout(700); b = g.locator('#edge').bounding_box(); assert b and (b['y'], b['height'], b['width']) == (0, 12, 393), (p.name, b)
        g = e.page(p.name); assert not g.is_visible('#edge'), p.name


@test
def 横にはみ出さない(e):
    for w, h in ((375, 667), (834, 1100), (800, 370)):
        for p in ('index.html', 'diff.html', 'log.html', 'day.html', 'dual.html', 'garage.html'):
            g = e.page(p, w=w, h=h); assert g.evaluate('document.documentElement.scrollWidth-innerWidth') <= 0, (p, w)


def main():
    s = http.server.ThreadingHTTPServer(('localhost', 0), functools.partial(Site, directory=str(ROOT)))
    threading.Thread(target=s.serve_forever, daemon=True).start(); bad = 0
    with sync_playwright() as p:
        b = p.chromium.launch()
        for f in TESTS:
            if len(sys.argv) > 1 and sys.argv[1] not in f.__name__: continue
            e = Env(b, f'http://localhost:{s.server_port}/')
            try:
                f(e); assert not e.errors, f'ページのエラー {e.errors}'; print('OK  ', f.__name__, flush=True)
            except Exception as x:
                bad += 1; print('NG  ', f.__name__, '\n     ', str(x)[:600] or traceback.format_exc()[-600:], flush=True)
            e.close()
        b.close()
    print(f'失敗 {bad}件' if bad else 'すべて成功'); sys.exit(bool(bad))


if __name__ == '__main__': main()
