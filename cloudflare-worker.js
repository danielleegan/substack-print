/**
 * Cloudflare Worker to proxy RSS feeds, handle CORS, and log URL submissions to Google Sheets
 */

import * as jose from 'jose';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

async function getGoogleAccessToken(serviceAccountJson) {
  const { client_email, private_key } = serviceAccountJson;
  const key = await jose.importPKCS8(private_key, 'RS256');
  const jwt = await new jose.SignJWT({ scope: 'https://www.googleapis.com/auth/spreadsheets' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(client_email)
    .setAudience('https://oauth2.googleapis.com/token')
    .setSubject(client_email)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Google OAuth failed: ${err}`);
  }
  const data = await res.json();
  return data.access_token;
}

async function appendToSheet(accessToken, spreadsheetId, sheetName, rows) {
  const range = `${sheetName}!A:D`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW`;
  const res = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ values: rows }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Sheets API failed: ${err}`);
  }
}

const MAX_RESPONSE = 8 * 1024 * 1024;
const buckets = new Map();
let cachedToken = null;
function reply(message, status=400) {
  return new Response(JSON.stringify({error:message}), {status, headers:{...CORS_HEADERS,'Content-Type':'application/json','Cache-Control':'no-store'}});
}
function publicURL(value) {
  const url=new URL(value);
  const host=url.hostname.toLowerCase();
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.port || !host.includes('.') || host.endsWith('.local') || host.endsWith('.localhost') || host.endsWith('.internal') || host.startsWith('[') || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host==='localhost') throw new Error('Use a public website URL.');
  if(url.href.length>4096)throw new Error('URL is too long.');
  return url;
}
async function limitedBody(response,limit) {
  if(Number(response.headers.get('content-length'))>limit)throw new Error('Response is too large.');
  const reader=response.body?.getReader();if(!reader)return '';
  const decoder=new TextDecoder();let bytes=0,text='';
  try {for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>limit)throw new Error('Response is too large.');text+=decoder.decode(value,{stream:true});}return text+decoder.decode();}
  catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
}
async function handleLogSubmission(request, env) {
  if(request.method!=='POST')return reply('Method not allowed',405);
  if(!env.GOOGLE_SERVICE_ACCOUNT_JSON || !env.SPREADSHEET_ID)return reply('Logging not configured',503);
  let body,urls;
  try {
    body=JSON.parse(await limitedBody(request,16384));
    if(!body || typeof body!=='object' || Array.isArray(body))throw new Error('Invalid request.');
    if(!['single','choose-articles'].includes(body.mode))throw new Error('Invalid mode.');
    if(typeof body.user_id!=='string' || body.user_id.length>100 || !/^[a-zA-Z0-9_-]*$/.test(body.user_id))throw new Error('Invalid user identifier.');
    const inputs=body.urls || (body.url ? [body.url] : []);
    if(!Array.isArray(inputs) || !inputs.length || inputs.length>30)throw new Error('Include 1 to 30 URLs.');
    urls=inputs.map(value=>{if(typeof value!=='string')throw new Error('Invalid URL.');const u=publicURL(value);return u.origin+u.pathname;});
  }catch(e){return reply(e.message);}
  try {
    const account=typeof env.GOOGLE_SERVICE_ACCOUNT_JSON==='string'?JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON):env.GOOGLE_SERVICE_ACCOUNT_JSON;
    if(!cachedToken || cachedToken.expires<Date.now() || cachedToken.account!==account.client_email)cachedToken={value:await getGoogleAccessToken(account),expires:Date.now()+50*60*1000,account:account.client_email};
    const rows=urls.map(url=>[new Date().toISOString(),body.user_id,body.mode,url]);
    await appendToSheet(cachedToken.value,env.SPREADSHEET_ID,env.SHEET_NAME || 'Sheet1',rows);
    return new Response(JSON.stringify({ok:true}),{headers:{...CORS_HEADERS,'Content-Type':'application/json','Cache-Control':'no-store'}});
  }catch{return reply('Could not record this submission.',502);}
}
async function handleRssProxy(request) {
  if(request.method!=='GET')return reply('Method not allowed',405);
  let target;
  try {target=publicURL(new URL(request.url).searchParams.get('url'));}catch{return reply('Use a valid public website URL.');}
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),15000);
  try {
    for(let redirects=0;redirects<=5;redirects++) {
      const response=await fetch(target.href,{signal:controller.signal,redirect:'manual',headers:{'User-Agent':'Mozilla/5.0 (compatible; SubstackPrint/2.0)',Accept:'application/rss+xml, application/xml, text/html, text/xml'}});
      if([301,302,303,307,308].includes(response.status)){
        await response.body?.cancel();
        const location=response.headers.get('location');if(!location)throw new Error('Missing redirect destination.');
        target=publicURL(new URL(location,target).href);continue;
      }
      if(!response.ok){await response.body?.cancel();return reply('Upstream returned HTTP '+response.status+'.',response.status);}
      const type=response.headers.get('content-type') || 'text/plain';
      if(!/^(?:text\/(?:html|plain|xml)|application\/(?:rss\+xml|atom\+xml|xml|json))/i.test(type)){await response.body?.cancel();return reply('This URL did not return an article or feed.',415);}
      const content=await limitedBody(response,MAX_RESPONSE);
      return new Response(content,{headers:{...CORS_HEADERS,'Content-Type':type,'Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'"}});
    }
    return reply('Too many redirects.',502);
  }catch(e){return reply(controller.signal.aborted?'The article server timed out.':'The article could not be fetched.',controller.signal.aborted?504:502);}
  finally{clearTimeout(timer);}
}
export default {
  async fetch(request,env) {
    if(request.method==='OPTIONS')return new Response(null,{headers:CORS_HEADERS});
    const path=new URL(request.url).pathname;
    if(path!=='/' && path!=='/log')return reply('Not found',404);
    // Best-effort per-isolate protection; configure an account-level rule for a global limit.
    const ip=request.headers.get('CF-Connecting-IP') || 'unknown';const key=path+':'+ip;
    const now=Date.now();const bucket=buckets.get(key);
    if(bucket && bucket.until>now){if(++bucket.count>(path==='/log'?20:90))return reply('Too many requests. Please retry in a minute.',429);}
    else{if(buckets.size>=5000)buckets.clear();buckets.set(key,{count:1,until:now+60000});}
    return path==='/log'?handleLogSubmission(request,env):handleRssProxy(request);
  },
};
