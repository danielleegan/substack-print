/* Sequential columns share exactly the same geometry on screen and in print. */
(function () {
    'use strict';
    const heading = el => /^H[1-6]$/.test(el.tagName);
    const meaningful = el => !!el.textContent.trim() || !!el.querySelector('img,hr') || el.matches('img,hr');
    const words = text => [...text.matchAll(/\S+\s*/gu)].map(m=>m.index+m[0].length);
    function blocks(container) {
        const result=[];
        function visit(node) {
            if(node.nodeType===Node.TEXT_NODE){if(node.textContent.trim()){const p=document.createElement('p');p.textContent=node.textContent;result.push(p);}return;}
            if(node.nodeType!==Node.ELEMENT_NODE)return;
            // Flatten publisher wrappers, keeping semantically related figures, notes, poetry and lists.
            if(node.matches('div,section,article') && !node.matches('.poetry-block,.image-with-caption-wrapper,.footnote,.footnote-content,.footnotes,.footnotes-section,.multi-substack-disclaimer,.article-title-bar,.article-author')) {
                [...node.childNodes].forEach(visit);
            } else if(meaningful(node) || node.matches('.article-title-bar')) result.push(node);
        }
        [...container.childNodes].forEach(visit);
        const grouped=[];
        for(let i=0;i<result.length;i++) {
            const node=result[i];
            if(heading(node)) {
                const group=document.createElement('div');group.className='heading-group';group.append(node);
                while(i+1<result.length && (heading(result[i+1]) || result[i+1].matches('.article-title-bar,.article-author')))group.append(result[++i]);
                if(i+1<result.length)group.append(result[++i]);
                grouped.push(group);
            } else if(node.matches('img,picture') && result[i+1]?.matches('figcaption,.image-caption')) {
                const group=document.createElement('figure');group.append(node,result[++i]);grouped.push(group);
            } else grouped.push(node);
        }
        return grouped;
    }
    function textRects(node) {
        const range=document.createRange();range.selectNodeContents(node);
        return [...range.getClientRects()].filter(r=>r.width>0 && r.height>0);
    }
    function fits(column) {
        const box=column.getBoundingClientRect();
        if(column.clientWidth===0 || column.clientHeight===0)return !column.children.length;
        return column.scrollHeight<=column.clientHeight+0.5 && [...column.children].every(el=> {
            const r=el.getBoundingClientRect();
            return r.bottom<=box.bottom+0.5 && r.right<=box.right+0.5;
        });
    }
    function splitAt(node,offset) {
        const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);let leaf,used=0;
        while((leaf=walker.nextNode())){if(used+leaf.length>=offset)break;used+=leaf.length;}
        if(!leaf)return null;
        const a=document.createRange();a.selectNodeContents(node);a.setEnd(leaf,offset-used);
        const b=document.createRange();b.selectNodeContents(node);b.setStart(leaf,offset-used);
        const left=node.cloneNode(false),right=node.cloneNode(false);left.append(a.cloneContents());right.append(b.cloneContents());
        right.classList.add('continued-block');
        // Hide a repeated marker only for the item that continues across this cut.
        let original=leaf.parentElement;
        while(original && original!==node.parentElement){
            if(original.tagName==='LI'){
                const path=[];let cursor=original;
                while(cursor!==node){path.unshift([...cursor.parentElement.children].indexOf(cursor));cursor=cursor.parentElement;}
                // Range clones keep just the open ancestor chain at the start of the remainder.
                let clone=right;
                for(let i=0;i<path.length;i++)clone=clone?.firstElementChild;
                if(clone?.tagName==='LI')clone.classList.add('continued-list-item');
            }
            if(original===node)break;original=original.parentElement;
        }
        if(node.tagName==='OL')right.start=right.querySelector(':scope > li')?.value ?? node.start;
        return [left,right];
    }
    function lineCount(el) {return new Set(textRects(el).map(r=>Math.round(r.top))).size;}
    function splitToFit(node,column) {
        if(node.matches('figure,img,picture,table,pre'))return null;
        // Cut only text outside atomic figures/tables; lists may contain both prose and images.
        const forbidden=[];let used=0;const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);let leaf;
        while((leaf=walker.nextNode())){if(leaf.parentElement.closest('figure,picture,table,pre'))forbidden.push([used,used+leaf.length]);used+=leaf.length;}
        const ends=words(node.textContent).filter(end=>!forbidden.some(([a,b])=>end>a && end<=b)); if(ends.length<2)return null;
        let lo=1,hi=ends.length-1,best=null;
        while(lo<=hi) {
            const mid=Math.floor((lo+hi)/2),pair=splitAt(node,ends[mid-1]);if(!pair)break;
            column.append(pair[0]);const ok=fits(column);pair[0].remove();
            if(ok){best={pair,index:mid};lo=mid+1;}else hi=mid-1;
        }
        if(!best)return null;
        // Do not leave a title alone or a one-line paragraph fragment at a column boundary.
        for(let attempt=0;attempt<12 && best.index>0;attempt++){
            const [left,right]=best.pair;
            column.append(left);
            const fragments=[...left.querySelectorAll('p,li,.poetry-block')].filter(el=>el.textContent.trim());
            const last=left.matches('p,.poetry-block')?left:fragments.at(-1);
            const leftLines=last?lineCount(last):lineCount(left);
            const hasHeading=left.classList.contains('heading-group');
            const hasBody=!hasHeading || [...left.children].some(el=>!heading(el) && !el.matches('.article-title-bar,.article-author') && meaningful(el));
            left.remove();
            if(!hasBody)return null;
            if(leftLines<2){
                best.index--;best.pair=splitAt(node,ends[best.index-1]);
                if(!best.pair)return null;
                continue;
            }
            const measure=document.createElement('div');measure.className=column.className;measure.style.cssText='position:absolute;visibility:hidden;width:'+column.clientWidth+'px;height:auto;';
            column.parentElement.append(measure);measure.append(right);const first=right.matches('p,.poetry-block')?right:right.querySelector('p,li,.poetry-block');const rightLines=lineCount(first || right);right.remove();measure.remove();
            if(rightLines!==1)return best.pair;
            best.index--;best.pair=splitAt(node,ends[best.index-1]);if(!best.pair)return null;
        }
        return null;
    }
    function fill(column, queue, allowSplit=true) {
        while(queue.length){
            const node=queue[0];column.append(node);
            if(fits(column)){queue.shift();continue;}
            node.remove();
            const pair=allowSplit?splitToFit(node,column):null;
            if(pair){column.append(pair[0]);queue[0]=pair[1];}
            break;
        }
    }
    async function settleAssets(root,signal) {
        const timeout=(promise,ms)=>new Promise(resolve=>{const id=setTimeout(resolve,ms);Promise.resolve(promise).catch(()=>{}).finally(()=>{clearTimeout(id);resolve();});});
        // Inserting an edition can request a new font only on the next layout pass.
        // Force that pass before reading FontFaceSet.ready (Safari may otherwise return the old resolved promise).
        void root.offsetHeight;
        await timeout(document.fonts?.ready,8000);
        if(document.fonts?.status==='loading')throw new Error('The newspaper fonts are still loading. Please retry in a moment.');
        await Promise.all([...root.querySelectorAll('img')].map(img=>timeout((async()=>{
            if(!img.complete)await new Promise(resolve=>{img.addEventListener('load',resolve,{once:true});img.addEventListener('error',resolve,{once:true});signal?.addEventListener('abort',resolve,{once:true});});
            if(img.decode)await img.decode();
        })(),8000)));
        if(signal?.aborted)throw signal.reason;
        const missing=[...root.querySelectorAll('img')].filter(img=>!img.complete || !img.naturalWidth);
        // Freeze a late image's box: it must never resize an already measured edition.
        missing.forEach(img=>{const box=document.createElement('span');box.className='missing-image';box.textContent='[Image unavailable'+(img.alt?': '+img.alt:'')+']';img.replaceWith(box);});
        return missing.length;
    }
    function adjustTitleFontSize(titleElement) {
        // Only adjust titles on the first page
        const firstPage = document.querySelector('.newsletter-page');
        if (!firstPage || !firstPage.contains(titleElement)) {
            return;
        }
        
        const container = titleElement.parentElement;
        const containerWidth = container.offsetWidth;
        const maxLines = 2;
        
        // Get computed styles
        const computedStyle = getComputedStyle(titleElement);
        const baseFontSize = parseFloat(computedStyle.fontSize);
        const fontFamily = computedStyle.fontFamily;
        const fontWeight = computedStyle.fontWeight;
        const letterSpacing = computedStyle.letterSpacing;
        const lineHeight = parseFloat(computedStyle.lineHeight);
        const paddingBottom = parseFloat(computedStyle.paddingBottom);
        
        // Create a temporary element to measure actual rendered height (text only, no padding)
        const temp = titleElement.cloneNode(true);
        temp.style.visibility = 'hidden';
        temp.style.position = 'absolute';
        temp.style.width = containerWidth + 'px';
        temp.style.height = 'auto';
        temp.style.fontSize = '';
        temp.style.whiteSpace = 'normal';
        temp.style.wordWrap = 'break-word';
        temp.style.overflow = 'visible';
        temp.style.paddingBottom = '0'; // Remove padding for measurement
        temp.style.marginBottom = '0';
        temp.style.marginTop = '0';
        document.body.appendChild(temp);
        
        // Binary search for optimal font size
        const minFontSize = baseFontSize * 0.6; // 60% of base
        const maxFontSize = baseFontSize * 2.0; // 200% of base
        let bestSize = baseFontSize;
        
        // Binary search
        let low = minFontSize;
        let high = maxFontSize;
        
        for (let i = 0; i < 20; i++) {
            const mid = (low + high) / 2;
            temp.style.fontSize = mid + 'px';
            
            // Force reflow
            temp.offsetHeight;
            
            // Measure only the text height (without padding)
            const actualHeight = temp.scrollHeight;
            const maxHeight = lineHeight * maxLines;
            
            if (actualHeight <= maxHeight) {
                bestSize = mid;
                low = mid;
            } else {
                high = mid;
            }
            
            // Stop if we're close enough
            if (high - low < 1) break;
        }
        
        document.body.removeChild(temp);
        
        // Apply the best size (padding will remain as set in CSS)
        titleElement.style.fontSize = bestSize + 'px';
    }
    function sizeTitles(root) {
        for (const title of root.querySelectorAll('.front-page .article-title')) {
            adjustTitleFontSize(title);
            title.classList.add(title.nextElementSibling?.classList.contains('article-subtitle') ? 'has-subtitle' : 'no-subtitle');
        }
    }
    function frontPage(root) {
        const page=root.querySelector('.front-page');const content=page.querySelector('.newsletter-content');
        const height=page.getBoundingClientRect().bottom-24-content.getBoundingClientRect().top;
        if(height<160)throw new Error('This newspaper title or description is too tall to fit. Please use a shorter newspaper name.');
        content.style.setProperty('height',height+'px','important');content.style.flex='none';
        const right=page.querySelector('.article-col-right'),body=right.querySelector('.article-content-right');
        const continued=right.querySelector('.article-continued');
        const queue=blocks(body);body.replaceChildren();
        const bottom=content.getBoundingClientRect().bottom;
        const available=bottom-body.getBoundingClientRect().top-30;
        body.style.height=Math.max(0,available)+'px';
        fill(body,queue);
        if(!queue.length)continued?.remove();
        const sections=[...page.querySelectorAll('.article-section')];
        const snippets=sections.map(s=>s.querySelector('.article-snippet'));
        const queues=snippets.map(s=>blocks(s));snippets.forEach(s=>s.replaceChildren());
        // Split available teaser space fairly; keep source excerpts contiguous and untouched elsewhere.
        const left=page.querySelector('.article-col-left');
        let fixed=0;
        sections.forEach(s=>{const st=getComputedStyle(s);fixed+=s.getBoundingClientRect().height+parseFloat(st.marginTop)+parseFloat(st.marginBottom);});
        const share=Math.max(0,(height-fixed-12)/Math.max(1,sections.length));
        snippets.forEach((snippet,i)=>{snippet.style.height=share+'px';fill(snippet,queues[i]);if(!snippet.textContent.trim()&&!snippet.querySelector('img'))snippet.textContent='Read this article inside.';});
        return queue;
    }
    function bodyPages(root,queue,mode) {
        const pages=[];
        while(queue.length) {
            if(pages.length>=120)throw new Error('This edition exceeds 120 pages. Please include fewer articles.');
            const page=document.createElement('div');page.className='newsletter-page continuation-page'+(mode==='normal'?'':' mode-'+mode);
            const area=document.createElement('div');area.className='newsletter-content';
            const grid=document.createElement('div');grid.className='article-columns-three-css';area.append(grid);page.append(area);root.append(page);
            for(let i=0;i<3;i++){
                const col=document.createElement('div');col.className='newspaper-column';grid.append(col);
            }
            for(const col of grid.children){
                const before=queue[0];fill(col,queue);
                if(before && queue[0]===before && !col.children.length){
                    throw new Error('A block is too large to fit a newspaper column. Please report the article URL so its formatting can be supported.');
                }
            }
            const number=document.createElement('div');number.className='page-number';number.textContent='Page '+(pages.length+2);page.append(number);pages.push(page);
        }
        return pages;
    }
    function validate(root) {
        let invalid=false;
        for(const col of root.querySelectorAll('.newspaper-column,.article-content-right,.article-snippet'))if(!fits(col))invalid=true;
        for(const page of root.querySelectorAll('.newsletter-page')){
            const bounds=page.getBoundingClientRect();
            const walker=document.createTreeWalker(page,NodeFilter.SHOW_TEXT);let node;
            while((node=walker.nextNode())){
                if(!node.textContent.trim())continue;
                for(const r of textRects(node))if(r.bottom>bounds.bottom+1 || r.right>bounds.right+1 || r.left<bounds.left-1){invalid=true;break;}
            }
        }
        if(invalid)throw new Error('The newspaper could not fit all content safely. Try fewer articles, or report the article URL.');
    }
    async function paginate(root,mode,signal) {
        root.classList.add('is-laying-out');
        try{
            const missing=await settleAssets(root,signal);root.classList.add('is-laying-out');sizeTitles(root);
            const canonical=s=>s.replace(/\s+/gu,'');
            const expected=canonical((root.querySelector('.article-content-right')?.textContent || '')+(root.querySelector('.article-columns-three-css')?.textContent || ''));
            const imageSources=selector=>[...root.querySelectorAll(selector)].map(img=>img.src).sort().join('\n');
            const expectedImages=imageSources('.article-content-right img,.article-columns-three-css img');
            const stream=root.querySelector('.article-columns-three-css');const body=stream?blocks(stream):[];
            root.querySelectorAll('.newsletter-page:not(.front-page)').forEach(p=>p.remove());
            const remaining=frontPage(root);bodyPages(root,[...remaining,...body],mode);
            for(const section of root.querySelectorAll('.article-section')){
                const id=section.dataset.articleId;const title=root.querySelector('.newspaper-column [data-article-id="'+id+'"]');
                if(title)section.querySelector('.article-continued').textContent='See Page '+([...root.querySelectorAll('.newsletter-page')].indexOf(title.closest('.newsletter-page'))+1);
            }
            const actual=canonical((root.querySelector('.article-content-right')?.textContent || '')+[...root.querySelectorAll('.newspaper-column')].map(c=>c.textContent).join(''));
            if(actual!==expected || imageSources('.article-content-right img,.newspaper-column img')!==expectedImages)throw new Error('The newspaper content check failed. Please report this article URL.');
            validate(root);return {pages:root.querySelectorAll('.newsletter-page').length,missingImages:missing};
        }finally{root.classList.remove('is-laying-out');}
    }
    window.NewsLayout={paginate,validate,blocks,splitAt,fill,settleAssets};
})();
