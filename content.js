/* Article normalization. Imported HTML is sanitized before it enters the live page. */
(function () {
    'use strict';
    const tags = 'p div section article span br hr h1 h2 h3 h4 h5 h6 strong b em i u s del ins small sup sub blockquote pre code ul ol li dl dt dd figure figcaption img picture source table thead tbody tfoot tr th td caption colgroup col a'.split(' ');
    const attrs = 'class id href src srcset alt title width height start reversed value colspan rowspan scope data-component-name data-attrs data-src data-original data-lazy-src data-image data-srcset data-lazy-srcset data-footnote-ref data-footnote-normalized data-article-index'.split(' ');
    const safeClasses = /^(?:footnote(?:s)?(?:-(?:anchor|content|list|section|reference|ref|label))?|normalized-footnotes|poetry-(?:block|stanza)|preformatted-block|hide-text|image-caption|featured-image|main-image|hero-image|post-image)$/;
    const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    function safeURL(value, base) {
        if (!String(value || '').trim()) return '';
        try {
            const u = new URL(value, base || location.href);
            return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : '';
        } catch { return ''; }
    }
    function clean(html, articleIndex = 0, baseURL) {
        if (!window.DOMPurify) throw new Error('Article formatting could not load. Please reload the page.');
        const root = DOMPurify.sanitize(String(html || ''), {
            ALLOWED_TAGS: tags, ALLOWED_ATTR: attrs, ALLOW_DATA_ATTR: false,
            RETURN_DOM: true, FORBID_TAGS: ['style','script','iframe','object','embed','svg','math'],
        });
        root.querySelectorAll('.subscribe-widget, .subscribe-button, .share-buttons, .button-wrapper, [data-component-name="SubscribeWidget"], [data-component-name="VideoEmbedPlayer"], [data-component-name="AudioEmbedPlayer"]').forEach(el => el.remove());
        // Preserve poetry's line breaks and split only actual stanza boundaries.
        root.querySelectorAll('[data-component-name="PreformattedTextBlockToDOM"], .preformatted-block').forEach(original => {
            if (!original.parentNode) return;
            if (original.nextElementSibling?.classList.contains('hide-text')) original.nextElementSibling.remove();
            const block = document.createElement('div');
            block.className = 'poetry-block poetry-stanza';
            block.innerHTML = original.innerHTML.replace(/\r?\n/g, '<br>');
            block.querySelectorAll('pre').forEach(pre => pre.replaceWith(...pre.childNodes));
            const chunks = block.innerHTML.split(/(?:<br\s*\/?>\s*){2,}/i).filter(s => s.trim());
            original.replaceWith(...chunks.map(chunk => { const stanza = block.cloneNode(false); stanza.innerHTML = chunk; return stanza; }));
        });
        root.querySelectorAll('img').forEach(img => {
            const lazy = img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('data-lazy-src') || img.getAttribute('data-image');
            let src = img.getAttribute('src') || '';
            if (lazy && (!src || /^(?:data:|about:)/i.test(src))) src = lazy;
            if (!src) src = (img.getAttribute('data-srcset') || img.getAttribute('srcset') || '').split(',')[0].trim().split(/\s+/)[0];
            const resolved = safeURL(src, baseURL);
            img.removeAttribute('srcset'); // One predictable image resource for preview and print.
            if (resolved) img.setAttribute('src', resolved); else img.removeAttribute('src');
            img.setAttribute('loading','eager'); img.setAttribute('decoding','async');
            img.removeAttribute('width'); img.removeAttribute('height');
        });
        root.querySelectorAll('ol').forEach(list => {
            const items=[...list.children].filter(item=>item.tagName==='LI');
            const step=list.reversed?-1:1;
            // Materialize every marker before pagination splits a list. Zero is a valid
            // start, and a reversed list without a start begins at its item count.
            let number=list.hasAttribute('start')?list.start:list.reversed?items.length:1;
            for(const item of items){if(item.hasAttribute('value'))number=item.value;item.value=number;number+=step;}
        });
        root.querySelectorAll('source').forEach(el => el.remove());
        const noteNumbers = new WeakMap();
        root.querySelectorAll('a').forEach(a => {
            const href = a.getAttribute('href') || '';
            const ref = a.classList.contains('footnote-anchor') && /#footnote-?(\d+)/i.exec(href);
            if (ref) {
                const sup = document.createElement('sup'); sup.className = 'footnote-ref';
                sup.dataset.footnoteRef = ref[1]; sup.dataset.articleIndex = String(articleIndex);
                sup.textContent = a.textContent || ref[1]; a.replaceWith(sup);
            } else if (/#footnote-anchor/i.test(href) && a.closest('.footnote, .footnotes, .footnotes-list')) {
                // Substack stores the note number on this backlink, not its wrapper.
                const note=a.closest('.footnote') || a.closest('li') || a.closest('.footnote-content');
                const number=/^footnote-?(\d+)$/i.exec(a.id)?.[1] || /#footnote-anchor-?(\d+)/i.exec(href)?.[1];
                if(note && number)noteNumbers.set(note,number);
                a.remove(); // Preserve its number below before removing the navigation control.
            } else {
                if (!a.textContent && a.getAttribute('data-component-name') === 'MentionUser') {
                    try { a.textContent = JSON.parse(a.getAttribute('data-attrs') || '{}').name || ''; } catch {}
                }
                a.replaceWith(...a.childNodes); // No trimming or loss of nested images/emphasis.
            }
        });
        root.querySelectorAll('.footnote, .footnote-content, .footnotes-list, .footnotes-list > li, [id^="footnote-"]').forEach(note => {
            if (note.matches('sup, a, span') || note.dataset.footnoteNormalized) return;
            note.dataset.articleIndex = String(articleIndex);
            if (note.matches('ol, ul')) {
                note.classList.add('normalized-footnotes');
            } else {
                const number = /^footnote-?(\d+)$/i.exec(note.id)?.[1] || noteNumbers.get(note);
                if (number && note.tagName==='LI' && note.parentElement.tagName==='OL')note.value=Number(number);
                else if (number && !note.querySelector('.footnote-label') && !new RegExp('^\\s*'+number+'[.]\\s').test(note.textContent)) {
                    const label = document.createElement('span'); label.className = 'footnote-label'; label.textContent = number + '. ';
                    (note.querySelector('p') || note).prepend(label);
                }
            }
            note.dataset.footnoteNormalized = 'true';
        });
        // Retain the deployed "Footnotes:" heading once per article, including
        // notes whose source number lived on a backlink rather than the wrapper.
        const firstNote=[...root.querySelectorAll('.footnote, .footnote-content, .footnotes, .footnotes-list, .footnotes-section, [id^="footnote-"]')]
            .find(note=>!note.matches('sup,a,span') && note.textContent.trim());
        if(firstNote && !root.querySelector('.footnotes-label')) {
            let section=firstNote;
            if(section.tagName==='LI')section=section.parentElement;
            if(section.matches('ol,ul')) {
                const wrapper=document.createElement('div');
                section.replaceWith(wrapper);wrapper.append(section);section=wrapper;
            }
            section.classList.add('footnotes-section');
            const label=document.createElement('div');label.className='footnotes-label';label.textContent='Footnotes:';
            section.prepend(label);
        }
        root.querySelectorAll('*').forEach(el => {
            // Source classes cannot opt content into application UI/layout selectors.
            el.className = [...el.classList].filter(c => safeClasses.test(c)).join(' ');
            if (!el.className) el.removeAttribute('class');
            if (el.id) el.id = 'article-' + articleIndex + '-' + el.id.replace(/^article-\d+-/,'');
            for (const name of [...el.attributes].map(a => a.name)) {
                if (name.startsWith('data-') && !['data-footnote-ref','data-footnote-normalized','data-article-index'].includes(name)) el.removeAttribute(name);
            }
        });
        // Top-level text and inline runs must remain visible when the paginator moves blocks.
        let run = null;
        for (const node of [...root.childNodes]) {
            const inline = node.nodeType === Node.TEXT_NODE || (node.nodeType === Node.ELEMENT_NODE && /^(SPAN|SUP|SUB|STRONG|B|EM|I|BR|CODE|SMALL)$/.test(node.tagName));
            if (inline) {
                if (!run) { run = document.createElement('p'); root.insertBefore(run,node); }
                run.append(node);
            } else run = null;
        }
        root.querySelectorAll('p').forEach(p => { if (!p.textContent.trim() && !p.querySelector('img,br')) p.remove(); });
        return root.innerHTML;
    }
    function embeddedData(html) {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        for (const script of doc.querySelectorAll('script')) {
            if (!script.textContent.includes('_preloads')) continue;
            try {
                const tree = acorn.parse(script.textContent, {ecmaVersion:'latest'});
                const stack = [tree];
                while (stack.length) {
                    const node = stack.pop();
                    if (!node || typeof node !== 'object') continue;
                    if (node.type === 'AssignmentExpression' && node.left?.type === 'MemberExpression' && node.left.object?.name === 'window' && (node.left.property?.name || node.left.property?.value) === '_preloads') {
                        const call = node.right;
                        if (call.type === 'CallExpression' && call.callee?.object?.name === 'JSON' && call.callee.property?.name === 'parse') {
                            const arg = call.arguments[0];
                            const value = arg?.type === 'Literal' ? arg.value : arg?.type === 'TemplateLiteral' && arg.expressions.length === 0 ? arg.quasis[0].value.cooked : null;
                            if (typeof value === 'string') return JSON.parse(value);
                        }
                    }
                    for (const v of Object.values(node)) if (v && typeof v === 'object') stack.push(...(Array.isArray(v) ? v : [v]));
                }
            } catch { /* Try the next data script, never execute publisher code. */ }
        }
        return null;
    }
    window.NewsContent = {clean, escapeHTML, safeURL, embeddedData};
})();
