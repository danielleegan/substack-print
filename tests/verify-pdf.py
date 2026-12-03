"""Check the native PDF exported by tests/browser.html (requires pdfplumber).
Usage: python tests/verify-pdf.py path/to/fixture.pdf
The front-page teasers repeat text intentionally; read only its main column.
"""
import json, re, sys
from pathlib import Path
import pdfplumber

expected = [f'{prefix}{n:04}' for prefix, count in [('ALPHA',180),('BETA',40),('GAMMA',40),('DELTA',60),('EPSILON',60),('ZETA',90)] for n in range(count)]
phrase = 'Everysentencemustsurvivethecolumnandpageboundaries,withitspunctuationandemphasisintact.'
with pdfplumber.open(sys.argv[1]) as doc:
    text = ''
    overflow = []
    for i, page in enumerate(doc.pages):
        assert (page.width, page.height) == (612,792), 'Expected Letter paper'
        boxes = [(260,18,594,756)] if i == 0 else [(18,18,198,756),(216,18,396,756),(414,18,594,756)]
        for box in boxes:
            text += (page.crop(box).extract_text() or '') + '\n'
        # The only text allowed below the body boundary is the page-number footer.
        bottom = page.crop((0,756,612,792)).extract_text() or ''
        allowed = r'(?:Continued on |See )?Page\s*\d+|\s+' if i == 0 else r'Page\s*\d+|\s+'
        if re.sub(allowed, '', bottom): overflow.append(i+1)
    compact = re.sub(r'\s+', '', text)
    found = re.findall(r'(?:ALPHA|BETA|GAMMA|DELTA|EPSILON|ZETA)\d{4}', compact)
    missing = [token for token in expected if token+phrase not in compact]
    result = dict(file=Path(sys.argv[1]).name,pages=len(doc.pages),completeSentences=470-len(missing),missingOrChangedSentences=missing,ordered=found==expected,overflowPages=overflow,finalSentence='LAST_SENTENCE_MUST_APPEAR.' in compact,footnotes=all(re.sub(r'\s+','',s) in compact for s in ['Original fifth footnote.','Another note paragraph.']))
    result['poetryAndCaption'] = all(re.sub(r'\s+','',s).lower() in compact.lower() for s in ['Poetry line one','Poetry line two','Second stanza first line','Second stanza second line','One image caption.','I wanted to read more.'])
    result['imageCount'] = sum(len(page.images) for page in doc.pages)
    result['passed'] = result['poetryAndCaption'] and result['imageCount']==2 and not missing and not overflow and result['ordered'] and result['finalSentence'] and result['footnotes']
    print(json.dumps(result,indent=2))
    sys.exit(0 if result['passed'] else 1)
