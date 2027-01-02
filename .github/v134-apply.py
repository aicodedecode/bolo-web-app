import os, pathlib
root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-fresh'))
eng = root / 'js' / 'asr' / 'engine.js'
src = eng.read_text()
old = 'this.o=[]};this.floor=0.004'
new = 'this.o=[];this.floor=0.004}'
assert src.count(old) == 1, f'worklet anchor count {src.count(old)}'
src = src.replace(old, new)
eng.write_text(src)
print('OK patched js/asr/engine.js (floor init moved into constructor)')

pkg = root / 'package.json'
p = pkg.read_text()
assert '"version": "1.3.3"' in p
pkg.write_text(p.replace('"version": "1.3.3"', '"version": "1.3.4"'))
print('OK bumped package.json')

sw = root / 'sw.js'
s = sw.read_text()
assert 'bolo-shell-v1.3.3' in s
sw.write_text(s.replace('bolo-shell-v1.3.3', 'bolo-shell-v1.3.4'))
print('OK bumped sw cache')
