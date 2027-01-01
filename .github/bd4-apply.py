# -*- coding: utf-8 -*-
import os
R = os.environ.get('BOLO_ROOT', os.getcwd())

def patch(path, old, new):
    p = os.path.join(R, path)
    s = open(p, encoding='utf-8').read()
    assert s.count(old) == 1, path + ': anchor not unique'
    open(p, 'w', encoding='utf-8').write(s.replace(old, new))

patch('js/app.js', "import { processNote } from './llm.js';",
      "import { processNote, answerQuestion } from './llm.js';")
patch('js/app.js', "import { getBestMimeType } from './asr/helper.js';",
      "import { getBestMimeType, formatDuration } from './asr/helper.js';")
patch('js/app.js', "import { ICONS, escapeHtml, formatDate, uid, showToast } from './ui.js';",
      "import { ICONS, escapeHtml, formatDate, uid, showToast, wordCount, modalResolver } from './ui.js';")
patch('js/ui.js',
      "export { ICONS, escapeHtml, formatAnswerWithCitations, wordCount, formatDate, greeting, uid, showToast, openConfirmModal, recorderHtml, engineChipHtml };",
      "export { ICONS, escapeHtml, formatAnswerWithCitations, wordCount, formatDate, greeting, uid, showToast, openConfirmModal, recorderHtml, engineChipHtml, modalResolver };")
patch('js/views/notes.js', "import { ICONS, escapeHtml, greeting, uid, showToast } from '../ui.js';",
      "import { ICONS, escapeHtml, greeting, uid, showToast, recorderHtml, engineChipHtml } from '../ui.js';")
print('V122 IMPORT FIXES OK')
