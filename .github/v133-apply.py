import os, pathlib

root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-fresh'))

eng = root / 'js' / 'asr' / 'engine.js'
t = eng.read_text()

anchor = 'const WORKLET = `class P extends'
assert t.count(anchor) == 1, 'WORKLET anchor not unique'
t = t.replace(anchor, '/* Mic feed for the ASR worker: downsampled to 16 kHz; 40 ms chunks under the\n   adaptive noise floor are zeroed so room noise (fan, traffic, hum) is not\n   transcribed as words. Speech must clear the floor by 2.5x to pass. */\nconst WORKLET = `class P extends', 1)

anchor = 'constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}'
assert t.count(anchor) == 1, 'worklet constructor anchor not unique'
t = t.replace(anchor, anchor + ';this.floor=0.004', 1)

anchor = 'if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}'
assert t.count(anchor) == 1, 'worklet post anchor not unique'
gated = ('if(this.o.length>=640){let o=Float32Array.from(this.o);this.o=[];'
         'let s=0;for(let j=0;j<o.length;j++)s+=o[j]*o[j];const rms=Math.sqrt(s/o.length);'
         'if(rms<this.floor*2.5){this.floor=Math.min(0.03,Math.max(0.0008,this.floor+(rms-this.floor)*0.08));o=new Float32Array(o.length)}'
         'else if(rms<this.floor*10){this.floor=Math.min(0.03,this.floor+(rms-this.floor)*0.01)}'
         'else{this.floor=Math.max(0.0008,this.floor*0.998)}'
         'this.port.postMessage(o,[o.buffer])}return true}}')
t = t.replace(anchor, gated, 1)
eng.write_text(t)
print('OK patched js/asr/engine.js')

app = root / 'js' / 'app.js'
s = app.read_text()
anchor = "  showToast(targetKind === 'journal' ? 'Journal entry saved.' : 'Note saved.');"
assert s.count(anchor) == 1, 'toast anchor not unique'
toast = ("  const savedToast = targetKind === 'journal' ? 'Journal entry saved.'\n"
         "    : chosenMode === 'todos' ? 'To-dos saved.'\n"
         "    : chosenMode === 'bullets' ? 'Key points saved.'\n"
         "    : chosenMode === 'email' ? 'Email draft saved.'\n"
         "    : 'Note saved.';\n"
         "  showToast(savedToast);")
s = s.replace(anchor, toast, 1)
app.write_text(s)
print('OK patched js/app.js')

pkg = root / 'package.json'
p = pkg.read_text()
assert '"version": "1.3.2"' in p, 'package version anchor missing'
pkg.write_text(p.replace('"version": "1.3.2"', '"version": "1.3.3"', 1))
print('OK bumped package.json')

sw = root / 'sw.js'
w = sw.read_text()
assert "const CACHE_NAME = 'bolo-shell-v1.3.2';" in w, 'sw cache anchor missing'
sw.write_text(w.replace("const CACHE_NAME = 'bolo-shell-v1.3.2';", "const CACHE_NAME = 'bolo-shell-v1.3.3';", 1))
print('OK bumped sw.js')
