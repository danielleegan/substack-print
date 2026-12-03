/* Bounded fetching and extraction; no DOM rendering or UI state lives here. */
(function () {
    'use strict';
    const proxy = 'https://substack-rss-proxy.daniellescoolemail.workers.dev';
    const maxBytes = 8 * 1024 * 1024;
    class LoadError extends Error {
        constructor(message, stage, url, status) { super(message); this.name='LoadError'; Object.assign(this,{stage,url,status}); }
    }
    function normalizeURL(input) {
        const raw = String(input || '').trim();
        if (!raw) throw new LoadError('Enter a publication or article URL.', 'url');
        let url;
        try { url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : 'https://' + raw); }
        catch { throw new LoadError('That URL is not valid. Copy the address from the article page.', 'url'); }
        if (!/^https?:$/.test(url.protocol) || url.username || url.password || !url.hostname.includes('.')) throw new LoadError('Use a public HTTP or HTTPS article URL.', 'url');
        url.hash = ''; return url.href;
    }
    async function read(url, {signal, timeout=12000, json=false} = {}) {
        const controller = new AbortController();
        const abort = () => controller.abort(signal?.reason);
        if (signal?.aborted) abort(); else signal?.addEventListener('abort',abort,{once:true});
        const timer = setTimeout(()=>controller.abort(new DOMException('The article server took too long to respond.','TimeoutError')),timeout);
        try {
            // Racing the complete operation also bounds body reads in implementations that ignore abort.
            const operation = (async()=>{
                const response = await fetch(url,{signal:controller.signal});
                if (!response.ok) throw new LoadError('The article server returned HTTP ' + response.status + '.', 'fetch',url,response.status);
                if (Number(response.headers.get('content-length')) > maxBytes) throw new LoadError('This response is too large to process.', 'fetch',url);
                let text = '';
                if (response.body?.getReader) {
                    const reader=response.body.getReader(), decoder=new TextDecoder(); let bytes=0;
                    try { for (;;) { const {done,value}=await reader.read(); if(done)break; bytes+=value.length; if(bytes>maxBytes)throw new LoadError('This response is too large to process.','fetch',url); text+=decoder.decode(value,{stream:true}); } text+=decoder.decode(); }
                    catch(e){await reader.cancel().catch(()=>{});throw e;} finally{reader.releaseLock();}
                } else { text=await response.text(); if(text.length>maxBytes)throw new LoadError('This response is too large to process.','fetch',url); }
                return json ? JSON.parse(text) : text;
            })();
            let rejectAbort;
            const aborted = new Promise((_,reject)=>{rejectAbort=()=>reject(controller.signal.reason || new DOMException('Cancelled','AbortError'));controller.signal.addEventListener('abort',rejectAbort,{once:true}); if(controller.signal.aborted)rejectAbort();});
            try { return await Promise.race([operation,aborted]); }
            finally { controller.signal.removeEventListener('abort',rejectAbort); }
        } finally { clearTimeout(timer); signal?.removeEventListener('abort',abort); }
    }
    async function alternatives(url, parse, signal, isFeed=false) {
        const attempts = [async s=>parse(await read(proxy+'?url='+encodeURIComponent(url),{signal:s}),url)];
        attempts.push(async s=>{const data=await read('https://api.allorigins.win/get?url='+encodeURIComponent(url),{signal:s,json:true});return parse(data.contents || data.content || '',url);});
        if(isFeed)attempts.push(async s=>parse(await read(url,{signal:s}),url));
        let firstError;
        try{return await attempts[0](signal);}catch(e){if(signal?.aborted)throw signal.reason;firstError=e;}
        const fallbackController = new AbortController();
        const cancel = ()=>fallbackController.abort(signal.reason);
        signal?.addEventListener('abort',cancel,{once:true});
        try { return await Promise.any(attempts.slice(1).map(fn=>fn(fallbackController.signal))); }
        catch(e){if(signal?.aborted)throw signal.reason;throw new LoadError(firstError.message || 'The article could not be loaded. Please try again.',firstError.stage || 'fetch',url,firstError.status);}
        finally { fallbackController.abort();signal?.removeEventListener('abort',cancel); }
    }
    function parseFeed(xml, url) {
        const doc=new DOMParser().parseFromString(xml,'text/xml');
        const channel=doc.querySelector('channel');
        if(doc.querySelector('parsererror') || !channel) throw new LoadError('The server did not return a valid publication feed.','extract',url);
        const items=[...channel.querySelectorAll('item')];
        // Match the deployed feed behavior: the last feed item's date supplies EST.
        const lastDate=new Date(items.at(-1)?.querySelector('pubDate')?.textContent || '');
        const establishedDate=isNaN(lastDate.getTime())?null:lastDate;
        const articles=items.slice(0,3).map(item=>({
            title:item.querySelector('title')?.textContent || 'Untitled',
            link:item.querySelector('link')?.textContent || url,
            author:[...item.children].find(el=>el.localName==='creator')?.textContent || '',
            pubDate:item.querySelector('pubDate')?.textContent || '',
            content:[...item.children].find(el=>el.localName==='encoded')?.textContent || item.querySelector('description')?.textContent || '',
        }));
        if(!articles.length)throw new LoadError('This publication feed contains no articles.','extract',url);
        return {publication:{title:channel.querySelector('title')?.textContent || new URL(url).hostname,description:channel.querySelector('description')?.textContent || '',establishedDate},articles};
    }
    function coverFromDocument(doc,url) {
        for(const selector of ['meta[property="og:image"]','meta[name="twitter:image"]','meta[property="twitter:image"]']) {
            const image=NewsContent.safeURL(doc.querySelector(selector)?.content,url);
            if(image) {
                // The social-preview CDN URL can crop a 1200×630 cover to 16:9.
                // Use its original source asset so the newspaper retains its proportions.
                try {
                    const preview=new URL(image);
                    if(preview.hostname==='substackcdn.com' && preview.pathname.startsWith('/image/fetch/')) {
                        const source=preview.pathname.match(/(?:https?%3A%2F%2F|https?:\/\/).*/i)?.[0];
                        const original=source && NewsContent.safeURL(decodeURIComponent(source));
                        if(original)return original;
                    }
                }catch{ /* Other publishers' image URLs remain unchanged. */ }
                return image;
            }
        }
        return '';
    }
    async function addLeadCover(data,signal) {
        const lead=data.articles[0];
        if(!lead?.link)return data;
        const controller=new AbortController();
        const cancel=()=>controller.abort(signal.reason);
        if(signal?.aborted)throw signal.reason;
        signal?.addEventListener('abort',cancel,{once:true});
        // Cover lookup is optional and must not make a readable feed fail.
        const timer=setTimeout(()=>controller.abort(),4000);
        try {
            lead.coverImage=await alternatives(lead.link,(html,url)=>{
                const cover=coverFromDocument(new DOMParser().parseFromString(html,'text/html'),url);
                if(!cover)throw new LoadError('No article cover available.','extract',url);
                return cover;
            },controller.signal);
        }catch(error){if(signal?.aborted)throw signal.reason;}
        finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
        return data;
    }
    function parseArticle(html,url) {
        const doc=new DOMParser().parseFromString(html,'text/html');
        const body=doc.querySelector('.body.markup, .body-markup, .post-content, .article-content, .entry-content');
        const data=NewsContent.embeddedData(html);
        const post=data?.post;
        if(!body?.textContent.trim() && !body?.querySelector('img') && !post?.body_html) throw new LoadError('No public article text was found. Open the article page and check that its text is available without signing in.','extract',url);
        const rss=doc.querySelector('link[rel="alternate"][type="application/rss+xml"]');
        // Keep the deployed title priority. A combined selector would choose
        // an earlier publication H1 before the actual post-title heading.
        const rawTitle=doc.querySelector('h1.post-title')?.textContent.trim()
            || doc.querySelector('h1[class*="post-title"]')?.textContent.trim()
            || doc.querySelector('h1')?.textContent.trim()
            || doc.querySelector('meta[property="og:title"]')?.content.trim()
            || post?.title || doc.title || '';
        const byIndex=rawTitle.toLowerCase().indexOf(' - by ');
        const pipeIndex=rawTitle.indexOf('|');
        const title=(byIndex>0?rawTitle.slice(0,byIndex):pipeIndex>0?rawTitle.slice(0,pipeIndex):rawTitle).trim() || 'No title found';
        return {
            title,
            coverImage:coverFromDocument(doc,url),
            author:doc.querySelector('meta[name="author"]')?.content || post?.publishedBylines?.[0]?.name || '',
            substackName:rss?.title || data?.pub?.name || '',
            content:(body?.textContent.trim() || body?.querySelector('img')) ? body.innerHTML : post.body_html,
            pubDate:post?.published_at || doc.querySelector('meta[property="article:published_time"]')?.content || '',link:url,
        };
    }
    async function publication(input, signal) {
        const url=new URL(normalizeURL(input));const feed=url.origin+'/feed';
        try {return await addLeadCover(await alternatives(feed,parseFeed,signal,true),signal);}
        catch(e){
            if(signal?.aborted)throw signal.reason;
            if(url.hostname==='rawandferal.substack.com') {
                try {
                    const cached=await read('cache/rawandferal.json',{signal,json:true,timeout:4000});
                    if(!cached.articles?.length)throw e;
                    return {...cached,notice:'The live feed is unavailable. Showing the saved example from '+new Date(cached.timestamp).toLocaleDateString('en-US')+'.'};
                }catch(cacheError){if(signal?.aborted)throw signal.reason;}
            }
            throw e;
        }
    }
    async function article(input, signal) { const url=normalizeURL(input);return alternatives(url,parseArticle,signal); }
    async function articles(input,signal) {
        const urls=[...new Set(String(input).split(/[\n,]+/).map(s=>s.trim()).filter(Boolean))];
        if(!urls.length)throw new LoadError('Enter at least one article URL.','url');
        if(urls.length>30)throw new LoadError('Please include at most 30 articles in one edition.','url');
        const results=new Array(urls.length);let cursor=0;
        await Promise.all(Array.from({length:Math.min(3,urls.length)},async()=>{
            while(cursor<urls.length){const i=cursor++;if(signal?.aborted)throw signal.reason;try{results[i]={article:await article(normalizeURL(urls[i]),signal)};}catch(error){if(signal?.aborted)throw signal.reason;results[i]={url:urls[i],error};}}
        }));
        return {articles:results.filter(r=>r.article).map(r=>r.article),failures:results.filter(r=>r.error),urls};
    }
    window.NewsLoad={read,normalizeURL,parseFeed,parseArticle,publication,article,articles,LoadError,proxy};
})();
