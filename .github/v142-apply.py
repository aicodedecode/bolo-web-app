import os, pathlib
root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-debug'))
css = root / 'css/app.css'
t = css.read_text()

old = '''  -webkit-font-smoothing: antialiased;
  -webkit-tap-highlight-color: transparent;
  overflow-x: hidden;
}'''
assert t.count(old) == 1, f'body overflow anchor count {t.count(old)}'
t = t.replace(old, '''  -webkit-font-smoothing: antialiased;
  -webkit-tap-highlight-color: transparent;
  /* overflow-x: hidden on body creates a scroll container and silently
     disables the sidebar's position: sticky, so the whole sidebar scrolled
     away with long pages. clip clips without creating one. */
  overflow-x: clip;
}''')

old = '''.sidebar {
  position: sticky;
  top: 0;
  height: 100vh;
  display: flex;
  flex-direction: column;
  padding: 22px 14px 18px;
  border-right: 1px solid var(--border);
}'''
assert t.count(old) == 1, f'sidebar anchor count {t.count(old)}'
t = t.replace(old, '''.sidebar {
  position: sticky;
  top: 0;
  align-self: start;
  height: 100vh;
  height: 100dvh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  padding: 22px 14px 18px;
  border-right: 1px solid var(--border);
}''')
css.write_text(t)

pkg = root / 'package.json'
t = pkg.read_text()
assert '"version": "1.4.1"' in t
pkg.write_text(t.replace('"version": "1.4.1"', '"version": "1.4.2"'))

sw = root / 'sw.js'
t = sw.read_text()
assert "const CACHE_NAME = 'bolo-shell-v1.4.1';" in t
sw.write_text(t.replace("const CACHE_NAME = 'bolo-shell-v1.4.1';", "const CACHE_NAME = 'bolo-shell-v1.4.2';"))

print('PATCH OK')
