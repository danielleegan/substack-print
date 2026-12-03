const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
function environment(){
 const dom=new JSDOM('<!doctype html><body></body>',{url:'https://substackprint.com',runScripts:'outside-only'});
 const w=dom.window;Object.assign(w,{fetch:global.fetch,TextDecoder,AbortController,DOMException});
 for(const file of ['vendor/purify.min.js','vendor/acorn.js','content.js','loader.js','layout.js','script.js'])w.eval(fs.readFileSync(file,'utf8')+(file==='script.js'?'\nwindow.testGenerate=generateNewsletter;window.testEdition=generateEdition;':''));
 return w;
}
test('cleanup preserves headings, bare text, linked prose, lists, poetry and footnote numbers',()=>{
 const w=environment(),html='<h3>First heading</h3>Bare text<p>I wanted to <a href="/p">read more.</a></p><ol start="4"><li>Fourth</li><li>Fifth</li></ol><div class="preformatted-block">Line one<br>Line two<br><br>Next stanza</div><a class="footnote-anchor" href="#footnote-5">5</a><div class="footnote" id="footnote-5"><p>Original note</p><p>Second paragraph</p></div>';
 const clean=w.NewsContent.clean(html,0,'https://sample.substack.com/p/test');const root=w.document.createElement('div');root.innerHTML=clean;
 assert.equal(root.querySelector('h3').textContent,'First heading');assert.match(root.textContent,/Bare textI wanted to read more\./);assert.equal(root.querySelector('ol').start,4);assert.equal(root.querySelectorAll('.poetry-stanza').length,2);assert.equal(root.querySelectorAll('.footnote-label').length,1);assert.equal(root.querySelector('.footnote-label').textContent,'5. ');assert.equal(w.NewsContent.clean(clean,0),clean);
 w.close();
});
test('sanitization removes active HTML and app layout classes',()=>{
 const w=environment();const clean=w.NewsContent.clean('<img src="https://example.com/a.jpg" onerror="alert(1)"><script>alert(1)</script><p class="newsletter-page hidden">Keep</p><a href="javascript:alert(1)">Words</a>',0);
 assert.doesNotMatch(clean,/onerror|<script|javascript:|newsletter-page|hidden/);assert.match(clean,/Words/);assert.equal(w.NewsContent.safeURL(''),'');w.close();
});
test('embedded JSON safely decodes escapes, and ISO dates do not break extraction',()=>{
 const w=environment();const data={post:{title:'A title',body_html:'<p>A line\nwith "quotes" \\ and apostrophe\'s.</p>',published_at:'2025-07-10T12:00:00Z'}};
 const html='<div class="body markup"> </div><script>window._preloads = JSON.parse('+JSON.stringify(JSON.stringify(data))+');</script>';
 const article=w.NewsLoad.parseArticle(html,'https://example.com/p/a');assert.equal(article.content,data.post.body_html);assert.equal(article.pubDate,data.post.published_at);assert.equal(w.NewsContent.embeddedData('<script>window._preloads = JSON.parse(runCode());</script>'),null);w.close();
});
test('invalid successful response falls back; a failed batch item preserves successes in order',async()=>{
 const w=environment();w.fetch=async url=>{const target=new URL(url).searchParams.get('url');if(target.includes('/bad'))return new Response('Nope',{status:503});if(url.startsWith(w.NewsLoad.proxy))return new Response('<html>Challenge</html>');return new Response(JSON.stringify({contents:'<h1>'+target+'</h1><div class="body markup"><p>Public prose.</p></div>'}));};
 const result=await w.NewsLoad.articles('https://example.com/one\nhttps://example.com/bad\nhttp://\nhttps://example.com/two');assert.equal(result.articles.length,2);assert.equal(result.failures.length,2);assert.match(result.articles[1].link,/two$/);w.close();
});
test('deadline includes a stalled body, and cancellation stops a pending fetch',async()=>{
 const w=environment();w.fetch=async()=>({ok:true,headers:new Headers(),text:()=>new Promise(()=>{})});
 await assert.rejects(w.NewsLoad.read('https://example.com',{timeout:20}),{name:'TimeoutError'});
 const controller=new AbortController();const pending=w.NewsLoad.read('https://example.com',{signal:controller.signal});controller.abort();await assert.rejects(pending,{name:'AbortError'});w.close();
});
test('splitting retains every character, nested markup, images, and list numbering',()=>{
 const w=environment(),node=w.document.createElement('ol');node.start=4;node.innerHTML='<li value="4"><p>First <em>long text</em></p><figure><img src="https://example.com/a"><figcaption>Caption</figcaption></figure></li><li value="5">Second text</li>';
 const [left,right]=w.NewsLayout.splitAt(node,node.textContent.indexOf('Second')+7);assert.equal(left.textContent+right.textContent,node.textContent);assert.equal(left.querySelectorAll('img').length+right.querySelectorAll('img').length,1);assert.equal(right.start,5);w.close();
});

test('newer submissions keep ownership when an older response arrives late',async()=>{
 const w=environment();w.document.body.innerHTML='<div id="newsletter-container"><div id="newsletter"></div></div><div id="error"></div><div id="edition-notice"></div><div id="loading"></div><button id="print-button"></button>';
 let resolveOld;w.NewsLoad.publication=input=>input==='old'?new Promise(r=>resolveOld=r):Promise.resolve({publication:{title:'New edition'},articles:[{title:'New article',content:'<p>New content</p>'}]});w.NewsLayout.paginate=async()=>({pages:1,missingImages:0});
 const old=w.testEdition({mode:'single',input:'old'});await w.testEdition({mode:'single',input:'new'});resolveOld({publication:{title:'Stale edition'},articles:[{title:'Old article',content:'<p>Old content</p>'}]});await old;
 assert.equal(w.document.body.dataset.generationState,'ready');assert.match(w.document.querySelector('#newsletter').textContent,/New content/);assert.doesNotMatch(w.document.querySelector('#newsletter').textContent,/Old content/);w.close();
});
test('publisher metadata cannot inject HTML into newspaper headings',()=>{
 const w=environment();const markup=w.testGenerate({title:'<img src=x onerror=alert(1)>',description:'<script>bad()</script>'},[{title:'<svg onload=alert(1)>',content:'<p>Article.</p>',pubDate:'2025-01-01T00:00:00Z'}]);const root=w.document.createElement('div');root.innerHTML=markup;assert.equal(root.querySelectorAll('script,svg,[onerror]').length,0);assert.match(root.textContent,/<img src=x/);w.close();
});

test('ordered footnotes retain their source number without a duplicate label',()=>{
 const w=environment();const root=w.document.createElement('div');root.innerHTML=w.NewsContent.clean('<ol class="footnotes-list"><li class="footnote" id="footnote-5"><p>Fifth note</p></li></ol>');assert.equal(root.querySelector('li').value,5);assert.equal(root.querySelectorAll('.footnote-label').length,0);w.close();
});

test('zero-based and reversed list markers survive cleanup and column splits',()=>{
 const w=environment(),root=w.document.createElement('div');
 root.innerHTML=w.NewsContent.clean('<ol start="0"><li>Zero entry</li><li>One entry</li></ol><ol reversed><li>Three entry</li><li value="0">Zero reset entry</li><li>Minus one entry</li></ol>');
 const [forward,reverse]=root.querySelectorAll('ol');
 assert.deepEqual([...forward.children].map(li=>li.value),[0,1]);
 assert.deepEqual([...reverse.children].map(li=>li.value),[3,0,-1]);
 assert.equal(reverse.reversed,true);
 const [left,right]=w.NewsLayout.splitAt(reverse,reverse.textContent.indexOf('reset')+6);
 assert.equal(right.start,0);assert.equal(right.reversed,true);
 assert.deepEqual([...right.children].map(li=>li.value),[0,-1]);
 assert.equal(left.textContent+right.textContent,reverse.textContent);
 assert.equal(w.NewsContent.clean(root.innerHTML),root.innerHTML);
 w.close();
});

test('real Substack backlink-numbered footnotes retain numbers, heading, emphasis and paragraphs',()=>{
 const w=environment();
 const html='<p>Main text<a class="footnote-anchor" href="#footnote-5">5</a></p><div class="footnote" data-component-name="FootnoteToDOM"><a id="footnote-5" href="#footnote-anchor-5" class="footnote-number">5</a><div class="footnote-content"><p>Original <em>fifth</em> footnote.</p><p>Another note paragraph.</p></div></div><div class="footnote"><a id="footnote-8" href="#footnote-anchor-8" class="footnote-number">8</a><div class="footnote-content"><p>Eighth note.</p></div></div>';
 const clean=w.NewsContent.clean(html,2),root=w.document.createElement('div');root.innerHTML=clean;
 assert.deepEqual([...root.querySelectorAll('.footnote-label')].map(e=>e.textContent),['5. ','8. ']);
 assert.equal(root.querySelectorAll('.footnotes-label').length,1);assert.equal(root.querySelector('.footnotes-label').textContent,'Footnotes:');
 assert.equal(root.querySelector('.footnote-ref').textContent,'5');assert.equal(root.querySelector('.footnote-content em').textContent,'fifth');
 assert.equal(root.querySelectorAll('.footnote-content p').length,3);assert.equal(w.NewsContent.clean(clean,2),clean);
 w.close();
});

test('numbered backlink footnotes in a list retain source numbers without duplicate markers',()=>{
 const w=environment(),root=w.document.createElement('div');
 root.innerHTML=w.NewsContent.clean('<ol class="footnotes-list"><li><a id="footnote-5" href="#footnote-anchor-5">5</a><p>Fifth note.</p></li><li><a id="footnote-8" href="#footnote-anchor-8">8</a><p>Eighth note.</p></li></ol>');
 assert.deepEqual([...root.querySelectorAll('li')].map(e=>e.value),[5,8]);assert.equal(root.querySelectorAll('.footnote-label').length,0);assert.equal(root.querySelectorAll('.footnotes-label').length,1);w.close();
});
