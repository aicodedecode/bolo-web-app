# -*- coding: utf-8 -*-
import os
R = os.environ.get('BOLO_ROOT', os.getcwd())
p = os.path.join(R, 'js/views/notes.js')
s = open(p, encoding='utf-8').read()
old = "import { saveEntry, saveAudio } from '../db.js';"
new = "import { saveEntry, saveAudio, listEntries } from '../db.js';"
assert s.count(old) == 1, 'anchor not unique'
s = s.replace(old, new)
open(p, 'w', encoding='utf-8').write(s)
print('NOTES IMPORT FIX OK')
