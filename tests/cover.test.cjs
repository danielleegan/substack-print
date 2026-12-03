const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
function environment(){
 const w=new JSDOM('<!doctype html><body></body>',{url:'http://localhost',runScripts:'outside-only'}).window;
 Object.assign(w,{fetch:global.fetch,TextDecoder,AbortController,DOMException});
 for(const f of ['vendor/purify.min.js','vendor/acorn.js','content.js','loader.js','script.js'])w.eval(fs.readFileSync(f,'utf8')+(f==='script.js'?'\nwindow.renderEdition=generateNewsletter;window.prepareCover=prepareLeadCover;':''));
 return w;
}
const articleHTML='<h1 class="post-title">Actual title</h1><div class="body markup"><p>Opening words.</p><figure><img src="https://example.com/first.jpg"><figcaption>First caption.</figcaption></figure><p>Closing words.</p></div>';
function render(w,article){const root=w.document.createElement('div');root.innerHTML=w.renderEdition({title:'Newspaper',establishedDate:'2021-06-01'},[article]);return root;}
test('article metadata supplies the selected cover and rejects unsafe URLs',()=>{
 const w=environment();
 const a=w.NewsLoad.parseArticle('<meta property="og:image" content="/chosen-cover.jpg">'+articleHTML,'https://example.com/p/story');
 assert.equal(a.coverImage,'https://example.com/chosen-cover.jpg');
 const b=w.NewsLoad.parseArticle('<meta property="og:image" content="javascript:bad()"><meta name="twitter:image" content="https://example.com/twitter.jpg">'+articleHTML,'https://example.com/p/story');
 assert.equal(b.coverImage,'https://example.com/twitter.jpg');w.close();
});
test('a different cover leaves the first body photo, caption and prose intact',()=>{
 const w=environment(),root=render(w,{title:'Story',content:articleHTML,coverImage:'https://example.com/cover.jpg'});
 assert.equal(root.querySelector('.featured-image img').getAttribute('src'),'https://example.com/cover.jpg');
 assert.equal(root.querySelector('.featured-image .image-caption'),null);
 assert.equal(root.querySelector('.article-content-right img').getAttribute('src'),'https://example.com/first.jpg');
 assert.equal(root.querySelector('.article-content-right figcaption').textContent,'First caption.');
 assert.match(root.querySelector('.article-content-right').textContent,/Opening words.*First caption.*Closing words/s);
 assert.equal(root.querySelector('.established').textContent,'EST. 2021');w.close();
});
test('a differently cropped version of the first image keeps its caption and is not duplicated',()=>{
 const w=environment(),source=encodeURIComponent('https://substack-post-media.s3.amazonaws.com/public/images/example.jpg');
 const body='https://substackcdn.com/image/fetch/w_1456,c_limit/'+source,cover='https://substackcdn.com/image/fetch/w_1200,h_675,c_fill/'+source;
 const root=render(w,{title:'Story',coverImage:cover,content:'<p>Words</p><figure><img src="'+body+'"><figcaption>Original caption</figcaption></figure>'});
 assert.equal(root.querySelector('.featured-image img').getAttribute('src'),cover);
 assert.equal(root.querySelector('.featured-image .image-caption').textContent,'Original caption');
 assert.equal(root.querySelectorAll('.article-content-right img').length,0);w.close();
});
test('missing or unsafe cover retains the previous first-image behavior',()=>{
 const w=environment();for(const coverImage of ['',undefined,'javascript:bad()']){
  const root=render(w,{title:'Story',content:articleHTML,coverImage});
  assert.equal(root.querySelector('.featured-image img').getAttribute('src'),'https://example.com/first.jpg');
  assert.equal(root.querySelector('.featured-image .image-caption').textContent,'First caption.');
 }w.close();
});
test('cover image failure falls back and cancellation does not complete an obsolete edition',async()=>{
 const w=environment();w.Image=class{set src(value){queueMicrotask(()=>this.onerror?.());}};
 const article={title:'Story',content:articleHTML,coverImage:'https://example.com/broken.jpg'};
 await w.prepareCover(article);assert.equal(article.coverImage,undefined);
 assert.equal(render(w,article).querySelector('.featured-image img').getAttribute('src'),'https://example.com/first.jpg');
 w.Image=class{set src(value){}};
 const controller=new AbortController();const pending=w.prepareCover({coverImage:'https://example.com/slow.jpg'},controller.signal);controller.abort();
 await assert.rejects(pending,{name:'AbortError'});w.close();
});
const feed='<rss><channel><title>Publication</title>'+[1,2,3].map(i=>'<item><title>Feed title '+i+'</title><link>https://example.com/p/'+i+'</link><description>Feed words '+i+'</description><pubDate>2021-06-01</pubDate></item>').join('')+'</channel></rss>';
test('publication cover lookup requests only the lead article and preserves RSS text and dates',async()=>{
 const w=environment(),targets=[];w.fetch=async request=>{const target=new URL(request).searchParams.get('url');targets.push(target);return new Response(target.endsWith('/feed')?feed:'<meta property="og:image" content="https://example.com/selected.jpg">');};
 const result=await w.NewsLoad.publication('https://example.com');
 assert.deepEqual(targets,['https://example.com/feed','https://example.com/p/1']);
 assert.equal(result.articles[0].coverImage,'https://example.com/selected.jpg');
 assert.equal(result.articles[0].content,'Feed words 1');assert.equal(result.articles[0].title,'Feed title 1');
 assert.equal(result.publication.establishedDate.getFullYear(),2021);assert.equal(result.articles[1].coverImage,undefined);w.close();
});
test('failed or stalled optional cover lookup cannot discard a successfully loaded feed',async()=>{
 for(const stalled of [false,true]){
  const w=environment(),nativeTimeout=w.setTimeout.bind(w);w.setTimeout=(fn,ms)=>nativeTimeout(fn,Math.min(ms,25));
  w.fetch=async request=>{const target=new URL(request).searchParams.get('url');if(target.endsWith('/feed'))return new Response(feed);if(stalled)return new Promise(()=>{});return new Response('Unavailable',{status:503});};
  const result=await w.NewsLoad.publication('https://example.com');assert.equal(result.articles.length,3);assert.equal(result.articles[0].coverImage,undefined);assert.equal(result.articles[0].content,'Feed words 1');w.close();
 }
});
test('Substack preview crops resolve to the original cover rather than losing its sides',()=>{
 const w=environment(),original='https://substack-post-media.s3.amazonaws.com/public/images/cover_1200x630.png';
 const preview='https://substackcdn.com/image/fetch/w_1200,h_675,c_fill/'+encodeURIComponent(original);
 const article=w.NewsLoad.parseArticle('<meta property="og:image" content="'+preview+'">'+articleHTML,'https://example.com/p/story');
 assert.equal(article.coverImage,original);w.close();
});
