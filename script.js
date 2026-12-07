'use strict';
// Newspaper presentation and request ownership. Content, loading, and pagination live in separate modules.
function formatHeaderDate(date) {
    const d = date || new Date();
    const days = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
    const months = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
                    'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
    const dayName = days[d.getDay()];
    const monthName = months[d.getMonth()];
    const day = d.getDate();
    const year = d.getFullYear();
    return `${dayName}, ${monthName} ${day}, ${year}`;
}

function findMainImage(doc) {
    if (!doc) return null;

    const featuredSelectors = [
        'figure.featured-image img',
        'figure.main-image img',
        'figure.hero-image img',
        'figure.post-image img',
        '.featured-image img',
        '.main-image img',
        '.hero-image img',
        '.post-image img',
        '[class*="featured"] img',
        '[class*="main-image"] img',
        '[class*="hero"] img'
    ];

    for (const selector of featuredSelectors) {
        const img = doc.querySelector(selector);
        if (img) {
            return img;
        }
    }

    const dataFeatured = doc.querySelector('img[data-featured], img[data-main], img[data-hero]');
    if (dataFeatured) {
        return dataFeatured;
    }

    const firstFigureImg = doc.querySelector('figure img');
    if (firstFigureImg) {
        return firstFigureImg;
    }

    return doc.querySelector('img');
}

function findLeadImage(doc,article) {
    const fallback=findMainImage(doc);
    const cover=article.coverImage && NewsContent.safeURL(article.coverImage,article.link);
    if(!cover)return fallback;
    const identity=value=>{
        try {
            const url=new URL(value,article.link || location.href);
            // Substack uses different resize/crop URLs for the same source image.
            if(url.hostname==='substackcdn.com' && url.pathname.startsWith('/image/fetch/')) {
                const source=url.pathname.match(/(?:https?%3A%2F%2F|https?:\/\/).*/i)?.[0];
                if(source)return decodeURIComponent(source);
            }
            return url.href;
        }catch{return value;}
    };
    if(fallback && identity(fallback.getAttribute('src'))===identity(cover)) {
        fallback.setAttribute('src',cover);
        return fallback;
    }
    // A different cover must not consume the first body photo or its caption.
    const image=doc.createElement('img');image.setAttribute('src',cover);return image;
}

async function prepareLeadCover(article,signal) {
    if(!article?.coverImage)return;
    const cover=NewsContent.safeURL(article.coverImage,article.link);
    if(!cover){delete article.coverImage;return;}
    if(signal?.aborted)throw signal.reason;
    const loaded=await new Promise(resolve=>{
        const image=new Image();
        const finish=ok=>{clearTimeout(timer);image.onload=image.onerror=null;signal?.removeEventListener('abort',cancel);resolve(ok);};
        const cancel=()=>finish(false);
        const timer=setTimeout(()=>finish(false),4000);
        image.onload=()=>finish(image.naturalWidth>0);image.onerror=cancel;
        signal?.addEventListener('abort',cancel,{once:true});image.src=cover;
    });
    if(signal?.aborted)throw signal.reason;
    if(!loaded)delete article.coverImage;
}

function generateNewsletter(publication, articles) {
    const mode = getCurrentMode();
    const modeClass = mode && mode !== 'normal' ? ` mode-${mode}` : '';
    const showAuthors = !!publication?.isMultiSubstack;
    const escapeHTML = (str) =>
        String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    const renderAuthorLine = (article) => {
        if (!showAuthors) return '';
        const author = (article?.author || '').trim();
        const substackName =
            (article?.substackName || article?.publication || article?.publicationName || '').trim();

        if (!author && !substackName) return '';
        if (author && substackName) {
            return `<div class="article-author">by ${escapeHTML(author)} from ${escapeHTML(substackName)}</div>`;
        }
        if (author) {
            return `<div class="article-author">by ${escapeHTML(author)}</div>`;
        }
        return `<div class="article-author">from ${escapeHTML(substackName)}</div>`;
    };
    const now = new Date();
    const pstFormatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Los_Angeles',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric'
    });
    const parts = pstFormatter.formatToParts(now);
    const year = parseInt(parts.find(p => p.type === 'year').value);
    const month = parseInt(parts.find(p => p.type === 'month').value) - 1; // Month is 0-indexed
    const day = parseInt(parts.find(p => p.type === 'day').value);
    const pstDate = new Date(year, month, day);

    const headerDate = formatHeaderDate(pstDate);
    // Preserve the deployed masthead's date selection and EST. label.
    const establishedDate = publication.establishedDate ? new Date(publication.establishedDate) : null;
    const articleDates = articles.filter(a=>a.pubDate).map(a=>new Date(a.pubDate)).filter(d=>!isNaN(d.getTime()));
    const establishedYear = establishedDate
        ? (isNaN(establishedDate.getTime()) ? now.getFullYear() : establishedDate.getFullYear())
        : articleDates.length ? new Date(Math.min(...articleDates)).getFullYear() : now.getFullYear();

    let html = `
        <div class="newsletter-page front-page${modeClass}">
            <div class="newsletter-masthead">
                <div class="masthead-top-url"><img src="logo.png" alt="Substack Print Logo"></div>
                <div class="masthead-title">${escapeHTML(publication.title || 'SUBSCRIPTION')}</div>
                <div class="masthead-tagline">${escapeHTML(publication.description || '')}</div>
                <div class="masthead-divider"></div>
                <div class="masthead-info-row">
                    <span class="volume">VOL. LXXVI</span>
                    <span class="date">${headerDate}</span>
                    <span class="established">EST. ${establishedYear}</span>
                </div>
                <div class="masthead-divider"></div>
            </div>
            <div class="newsletter-content">
    `;

    if (articles.length >= 1) {
        const article1 = articles[0]; // Most recent article
        const article2 = articles[1] || null;
        const article3 = articles[2] || null;

        const cleanContent1 = article1.content;
        const parser = new DOMParser();
        const contentDoc1 = parser.parseFromString(cleanContent1, 'text/html');
        const mainImage = findLeadImage(contentDoc1,article1);
        let imageHTML = '';
        let imageCaption = '';

        if (mainImage) {
            const parentFigure = mainImage.closest('figure');
            const figcaption = parentFigure ? parentFigure.querySelector('figcaption, .image-caption') : null;
            imageCaption = figcaption ? figcaption.textContent : '';
            mainImage.remove();
            if (figcaption) figcaption.remove();
            if (parentFigure && parentFigure.children.length === 0) {
                parentFigure.remove();
            }
        }

        const article1ContentPage1 = contentDoc1.body.innerHTML;

        if (mainImage) {
            const imgSrc = mainImage.getAttribute('src') || mainImage.getAttribute('data-src') || '';
            imageHTML = `
                <div class="featured-image">
                    <img src="${escapeHTML(imgSrc)}" alt="${escapeHTML(article1.title)}">
                    ${imageCaption ? `<div class="image-caption">${escapeHTML(imageCaption)}</div>` : ''}
                </div>
            `;
        }

        let article2Page = 2;
        let article3Page = 3;

        html += `
            <div class="article-featured">
                <div class="article-columns">
                    <div class="article-col-left">
        `;

        if (article2) {
            const cleanContent2 = article2.content;
            const contentDoc2 = parser.parseFromString(cleanContent2, 'text/html');

            const paragraphs2 = Array.from(contentDoc2.body.children);
            const snippet2 = paragraphs2
                .map(p => p.outerHTML).join('');

            html += `
                        <div class="article-section" data-article-id="1">
                            <h2 class="article-title">${escapeHTML(article2.title)}</h2>
                            <div class="article-title-bar-front"></div>
                            ${renderAuthorLine(article2)}
                            <div class="article-snippet">${snippet2}</div>
                            <div class="article-continued">See Page ${article2Page}</div>
                        </div>
            `;
        }

        if (article3) {
            const cleanContent3 = article3.content;
            const contentDoc3 = parser.parseFromString(cleanContent3, 'text/html');

            const mainImage3 = findMainImage(contentDoc3);
            let imageHTML3 = '';
            let imageCaption3 = '';

            if (mainImage3) {
                const imgSrc3 = mainImage3.getAttribute('src') || mainImage3.getAttribute('data-src') || '';
                const parentFigure3 = mainImage3.closest('figure');
                const figcaption3 = parentFigure3 ? parentFigure3.querySelector('figcaption, .image-caption') : null;
                imageCaption3 = figcaption3 ? figcaption3.textContent : '';
                mainImage3.remove();
                if (figcaption3) figcaption3.remove();
                if (parentFigure3 && parentFigure3.children.length === 0) {
                    parentFigure3.remove();
                }

                imageHTML3 = `
                    <div class="article-image">
                        <img src="${escapeHTML(imgSrc3)}" alt="${escapeHTML(article3.title)}">
                        ${imageCaption3 ? `<div class="image-caption">${escapeHTML(imageCaption3)}</div>` : ''}
                    </div>
                `;
            }

            const paragraphs3 = Array.from(contentDoc3.body.children);
            const snippet3 = paragraphs3
                .map(p => p.outerHTML).join('');

            html += `
                        <div class="article-section" data-article-id="2">
                            <h2 class="article-title">${escapeHTML(article3.title)}</h2>
                            <div class="article-title-bar-front"></div>
                            ${renderAuthorLine(article3)}
                            ${imageHTML3}
                            <div class="article-snippet">${snippet3}</div>
                            <div class="article-continued">See Page ${article3Page}</div>
                        </div>
            `;
        }

        html += `
                    </div>
                    <div class="article-col-right">
                        ${imageHTML}
                        <h2 class="article-title">${escapeHTML(article1.title)}</h2>
                        <div class="article-title-bar-front"></div>
                        ${renderAuthorLine(article1)}
                        <div class="article-content-right">${article1ContentPage1}</div>
                        ${article1ContentPage1.trim().length > 0 ? '<div class="article-continued">Continued on Page 2</div>' : ''}
                    </div>
                </div>
            </div>
        `;
    }

    html += `
            </div>
        </div>
    `;

    if (articles.length >= 1) {
        let allContent = ''; // Single content stream that will flow across columns

        for (let i = 1; i < articles.length; i++) {
            const article = articles[i];
            const cleanContent = article.content;

            allContent += `<h2 class="article-title" data-article-id="${i}">${escapeHTML(article.title)}</h2>`;
            allContent += '<div class="article-title-bar"></div>'; // Horizontal bar after title for print
            allContent += renderAuthorLine(article);
            allContent += cleanContent;
        }

        html += `
            <div class="newsletter-page${modeClass}">
                <div class="newsletter-content">
                    <div class="article-columns-three-css">
                        ${allContent}
                    </div>
                </div>
            </div>
        `;
    }

    return html;
}

function appendMultiSubstackDisclaimer(urls) {
    document.querySelectorAll('.multi-substack-disclaimer').forEach(el => el.remove());

    const allBodyContainers = Array.from(document.querySelectorAll('.newsletter-page .article-columns-three-css'));
    let target = allBodyContainers[allBodyContainers.length - 1] || null;

    if (!target) {
        const firstPage = document.querySelector('.newsletter-page');
        target = firstPage?.querySelector('.article-col-right .article-content-right') || null;
    }
    if (!target) return;

    const wrapper = document.createElement('div');
    wrapper.className = 'multi-substack-disclaimer';

    const hr = document.createElement('hr');
    wrapper.appendChild(hr);

    const heading = document.createElement('p');
    const strong = document.createElement('strong');
    strong.textContent = 'Articles included in your edition of the Substack Print:';
    heading.appendChild(strong);
    wrapper.appendChild(heading);

    const urlsContainer = document.createElement('div');
    urlsContainer.className = 'multi-substack-urls';
    (urls || []).forEach(u => {
        const line = document.createElement('div');
        line.className = 'multi-substack-url';
        line.textContent = u;
        urlsContainer.appendChild(line);
    });
    wrapper.appendChild(urlsContainer);

    const p2 = document.createElement('p');
    p2.textContent =
        'Don’t forget to like, comment, subscribe, and otherwise support these writers online. The Substack Print is designed to be a supplement to help you read without the distraction of the internet, but it’s important to still share your appreciation and compensate writers when financially able!';
    wrapper.appendChild(p2);

    const p3 = document.createElement('p');
    const em = document.createElement('em');
    em.textContent =
        "The Substack Print isn't affiliated with Substack HQ, it was made by artist and mischief-maker raw & feral (rawandferal.substack.com).";
    p3.appendChild(em);
    wrapper.appendChild(p3);

    const p4 = document.createElement('p');
    p4.textContent = 'substackprint.com';
    wrapper.appendChild(p4);

    target.appendChild(wrapper);
}

let generation = 0;
let activeRequest = null;
function getCurrentMode() { return document.getElementById('mode-select')?.value || 'normal'; }
function applyModeToPages() {
    const mode=getCurrentMode();
    document.querySelectorAll('.newsletter-page').forEach(page=>{
        page.classList.remove('mode-evil','mode-chris-best','mode-chris-worst');
        if(mode!=='normal')page.classList.add('mode-'+mode);
    });
    updateMobileElements();
    if(document.querySelector('.newsletter-page'))track('mode_changed',{mode});
}
function updateMobileElements() {
    const visible=!document.getElementById('newsletter-container').classList.contains('hidden');
    for(const id of ['mobile-message','mobile-front-page-label','mobile-example-label','mobile-example-images'])document.getElementById(id)?.classList.toggle('hidden',!visible);
    if(window.innerWidth<=768){
        // Keep the established preview size unless a narrow screen would clip it.
        const container=document.getElementById('newsletter-container');
        const page=document.querySelector('#newsletter .front-page');
        if(visible && page?.offsetWidth && container.clientWidth){
            document.getElementById('newsletter').style.setProperty('--mobile-preview-scale',String(Math.min(0.4,container.clientWidth/page.offsetWidth)));
        }
        const mode=getCurrentMode();
        document.querySelectorAll('#mobile-example-images img').forEach((img,i)=>{
            const name=i===0?'front-page':'page-'+(i+1);const src='example-output/'+mode+'/'+name+'.jpg';
            if(img.getAttribute('src')!==src)img.src=src;
        });
    }
}
function track(name,data={}) { if(location.hostname==='substackprint.com' && window.posthog)posthog.capture(name,data); }
function setState(state,message='') {
    document.body.dataset.generationState=state;
    const loading=document.getElementById('loading');loading.textContent=message;loading.classList.toggle('hidden',state!=='loading');
    document.getElementById('print-button').disabled=state!=='ready';
    document.getElementById('newsletter').setAttribute('aria-busy',String(state==='loading'));
}
function showError(message) {
    const el=document.getElementById('error');
    el.textContent=message+' You can retry, or check the ';
    const help=document.createElement('a');help.href='/faq';help.textContent='FAQs / Help';
    el.append(help,document.createTextNode('.'));el.classList.remove('hidden');
}
function logSubmission(input,mode) {
    if(location.hostname!=='substackprint.com')return;
    const urls=String(input).split(/[\n,]+/).map(s=>s.trim()).filter(Boolean).map(s=>{try{const u=new URL(NewsLoad.normalizeURL(s));return u.origin+u.pathname;}catch{return null;}}).filter(Boolean);
    if(!urls.length)return;
    let uid='';try{uid=localStorage.getItem('sp_uid') || crypto.randomUUID();localStorage.setItem('sp_uid',uid);}catch{}
    fetch(NewsLoad.proxy+'/log',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({urls,user_id:uid,mode})}).catch(()=>{});
}
async function generateEdition(submission) {
    const id=++generation;activeRequest?.abort();const controller=new AbortController();activeRequest=controller;
    document.getElementById('error').classList.add('hidden');document.getElementById('edition-notice').replaceChildren();
    document.getElementById('newsletter-container').classList.add('hidden');updateMobileElements();setState('loading','Getting your articles…');
    try {
        let data;
        if(submission.mode==='multi'){
            data=await NewsLoad.articles(submission.input,controller.signal);
            data.publication={title:submission.title || 'Choose Articles',description:'',isMultiSubstack:true};
            if(!data.articles.length)throw data.failures[0]?.error || new Error('No articles could be loaded.');
        }else data=await NewsLoad.publication(submission.input,controller.signal);
        if(id!==generation)return;
        await prepareLeadCover(data.articles[0],controller.signal);
        if(id!==generation)return;
        const articles=data.articles.map((article,index)=>({...article,content:NewsContent.clean(article.content,index,article.link)}));
        const root=document.getElementById('newsletter');root.innerHTML=generateNewsletter(data.publication,articles);
        // Teasers repeat source text intentionally, but must not repeat document IDs.
        root.querySelectorAll('.article-snippet [id]').forEach(el=>el.removeAttribute('id'));
        if(submission.mode==='multi')appendMultiSubstackDisclaimer(articles.map(a=>a.link));
        document.getElementById('newsletter-container').classList.remove('hidden');
        setState('loading','Arranging the newspaper and checking every page…');
        const layout=await NewsLayout.paginate(root,getCurrentMode(),controller.signal);
        if(id!==generation)return;
        const notice=document.getElementById('edition-notice');
        if(data.notice){const p=document.createElement('p');p.textContent=data.notice;notice.append(p);}
        if(data.failures?.length){
            const p=document.createElement('p');p.textContent=`${data.failures.length} article(s) could not be loaded. This edition contains only the ${articles.length} successfully loaded article(s):`;notice.append(p);
            const list=document.createElement('ul');data.failures.forEach(f=>{const li=document.createElement('li');li.textContent=f.url+' — '+f.error.message;list.append(li);});notice.append(list);
            const retry=document.createElement('button');retry.type='button';retry.textContent='Retry this edition';retry.addEventListener('click',()=>generateEdition(submission));notice.append(retry);
        }
        if(layout.missingImages){const p=document.createElement('p');p.textContent=`${layout.missingImages} image(s) could not be loaded. Their locations are marked in the newspaper.`;notice.append(p);}
        document.getElementById('print-button').textContent=data.failures?.length?'Print '+articles.length+' loaded articles':'Print/Save as PDF';
        setState('ready');updateMobileElements();track('newsletter_generated',{publication:submission.mode==='multi'?'CHOOSE_ARTICLES':data.publication.title,article_count:articles.length,mode:getCurrentMode(),used_cache:!!data.notice,page_count:layout.pages,partial:!!data.failures?.length,version:2});
    } catch(error) {
        if(id!==generation || controller.signal.aborted)return;
        document.getElementById('newsletter-container').classList.add('hidden');setState('error');updateMobileElements();
        showError(error.message || 'The newspaper could not be generated.');
        track('newsletter_error',{error_message:error.message,url:submission.mode==='multi'?'choose-articles':submission.input,stage:error.stage || 'layout',status:error.status,version:2});
    }
}
function printNewsletter() {
    if(document.body.dataset.generationState!=='ready')return;
    try{const root=document.getElementById('newsletter');root.classList.add('is-laying-out');try{NewsLayout.validate(root);}finally{root.classList.remove('is-laying-out');}track('print_clicked',{version:2});window.print();}
    catch(e){showError(e.message);setState('error');}
}
document.addEventListener('DOMContentLoaded',()=>{
    const form=document.getElementById('substack-form');if(!form)return;
    track('page_loaded');
    const mode=()=>document.querySelector('[name="publication-mode"]:checked').value;
    const submission=()=>({mode:mode(),input:document.getElementById(mode()==='multi'?'substack-urls':'substack-url').value,title:document.getElementById('multi-newspaper-title').value.trim()});
    const updateMode=()=>{
        const multi=mode()==='multi';
        document.getElementById('single-publication-fields').classList.toggle('hidden',multi);
        document.getElementById('multi-publication-fields').classList.toggle('hidden',!multi);
        document.getElementById('substack-url').required=!multi;document.getElementById('substack-urls').required=multi;
        document.getElementById('publication-mode-explanation').textContent=multi?'Select whatever articles you want':'Pulls the three latest articles from one Substack publication';
        // As deployed, switching modes clears the previous edition. Only the
        // first switch to Choose Articles automatically loads its example.
        activeRequest?.abort();generation++;
        document.getElementById('newsletter-container').classList.add('hidden');
        document.getElementById('newsletter').replaceChildren();
        document.getElementById('error').classList.add('hidden');
        document.getElementById('edition-notice').replaceChildren();
        setState('idle');updateMobileElements();
        const multiFields=document.getElementById('multi-publication-fields');
        if(multi && multiFields.dataset.autoLoaded!=='true' && submission().input.trim()){
            multiFields.dataset.autoLoaded='true';generateEdition(submission());
        }
    };
    form.addEventListener('submit',e=>{e.preventDefault();const data=submission();logSubmission(data.input,data.mode==='multi'?'choose-articles':'single');track('newsletter_requested',{url:data.mode==='multi'?'choose-articles':data.input.trim().replace(/^(?!https?:\/\/)/i,'https://')});generateEdition(data);});
    document.querySelectorAll('[name="publication-mode"]').forEach(el=>el.addEventListener('change',updateMode));
    document.getElementById('mode-select').addEventListener('change',applyModeToPages);
    document.getElementById('print-button').addEventListener('click',printNewsletter);
    window.addEventListener('resize',updateMobileElements);
    updateMode();
    if(mode()==='single')generateEdition(submission());
});
