"""全ページを、架空のログを入れて撮る。使い方: python shoot.py 出力先のフォルダ"""
import functools, http.server, pathlib, sys, threading

root = pathlib.Path(__file__).resolve().parents[3]
out = pathlib.Path(sys.argv[1]).resolve(); out.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(root / 'tests')); sys.argv = ['run.py']
import run
from playwright.sync_api import sync_playwright

SIZES = {'iphone': (393, 852), 'ipad': (820, 1180), 'ipad-yoko': (1180, 820)}


def shots(g, name):
    for k, (w, h) in SIZES.items():
        for c in ('dark', 'light'):
            g.emulate_media(color_scheme=c); g.set_viewport_size({'width': w, 'height': h}); g.wait_for_timeout(450); g.evaluate('scrollTo(0,0)'); g.wait_for_timeout(150)
            g.screenshot(path=str(out / f'{name}-{k}-{c}.png'))
            over = g.evaluate('document.documentElement.scrollWidth-innerWidth')
            if over > 0: print('横にはみ出しています', name, k, over)


srv = http.server.ThreadingHTTPServer(('localhost', 0), functools.partial(run.Site, directory=str(root))); threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch(); e = run.Env(b, f'http://localhost:{srv.server_port}/')
    g = run.garage(e, 'old.bon4', 'new.bon4'); g.wait_for_timeout(600); shots(g, 'garage')
    g.set_viewport_size({'width': 393, 'height': 852}); g.goto(e.url); g.wait_for_timeout(900); g.locator('.crs.on').count() or g.locator('.ch').first.click(); g.wait_for_timeout(600); shots(g, 'home')
    g = run.log_diff(e); g.click('#done'); g.wait_for_timeout(400); shots(g, 'logdiff')
    g = run.log_player(e); g.click('#done'); g.wait_for_timeout(300); shots(g, 'logplayer')
    g = run.dual(e); shots(g, 'dual')
    g.goto(e.url + 'diff.html'); g.wait_for_timeout(400)
    if g.is_visible('#compactOff'): g.click('#compactOff')
    for k, u in (('A', 'abcdefghijk'), ('B', 'ABCDEFGHIJK')): g.fill('#url' + k, 'https://youtu.be/' + u); g.click('#load' + k)
    g.wait_for_timeout(1200); shots(g, 'diff')
    print('エラー', e.errors or 'なし'); print(len(list(out.glob('*.png'))), '枚を', out, 'に撮りました')
