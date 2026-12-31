/* Required theme assets. Small verified packs share the existing per-file cache. */
(function () {
  if (typeof window === 'undefined') return;
  const CACHE = 'stronghold-ui-themes-v1';
  const MARKER = 'X-SP-UI-SHA256';
  // Where a finished verification leaves the name of the pack it verified (see prepare): a cache entry, so it lives and
  // dies with the cache it describes.
  const VERIFIED = '/__sp-theme-verified__/';
  const digest = async bytes => globalThis.crypto?.subtle
    ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2,'0')).join('')
    : window.__spThemeDigest(bytes);
  // A cheap stable fold of a short string. The verification record only has to tell one pack from another, so it needs
  // neither crypto.subtle nor a TextEncoder — the preloader runs in hosts (and test sandboxes) that have neither.
  const fold = s => {
    let a = 2166136261, b = 7;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619) >>> 0; b = (Math.imul(b, 31) + c) >>> 0; }
    return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
  };
  // LAN HTTP pages retain the game's existing support without secure-context browser APIs.
  const memory = new Map();
  const volatileCache = {
    async match(url) { return memory.get(url)?.clone(); },
    async put(url, response) { memory.set(url, response.clone()); },
  };
  const mb = n => (n / 1048576).toFixed(1);
  function create(manifest, t = (msg, params) => msg.replace(/\{(\w+)\}/g, (token, key) => params?.[key] ?? token)) {
    const formatProgress = (done, count, p) => !p ? t('正在准备界面资源 {done}/{total}', { done, total: count })
      : p.phase === 'checking' ? t('正在检查已有资源 {done}/{total}', { done, total: count })
        : t('下载 {loaded} / {size} MB · 已校验 {done}/{total}', { loaded: mb(p.loaded), size: mb(p.total), done, total: count });
    const pending = new Map();
    function prepare(profile, onProgress = () => {}, {signal} = {}) {
      if(!manifest.profiles[profile]) return Promise.reject(new Error(t('该主题尚未开放')));
      if(pending.has(profile)) return pending.get(profile);
      const controller = new AbortController();
      const cancel = () => controller.abort(signal?.reason || new DOMException(t('已暂停'),'AbortError'));
      if(signal?.aborted) cancel(); else signal?.addEventListener('abort',cancel,{once:true});
      const check = () => { if(controller.signal.aborted) throw controller.signal.reason; };
      const task = (async () => {
        const cache=globalThis.caches ? await caches.open(CACHE) : volatileCache, groups=manifest.profiles[profile].groups;
        const files=manifest.files.filter(f=>groups.includes(f.group));
        const parts=manifest.parts.filter(p=>groups.includes(p.group));
        const total=files.reduce((n,f)=>n+f.size,0), present=new Set(), moving=new Map();
        let done=0, saved=0, lastNotice=0, phase='checking';
        const progress=(force=false)=>{
          const now=performance.now();if(!force && now-lastNotice<100)return;lastNotice=now;
          let loaded=saved;
          for(const p of moving.values()) loaded+=p.size ? Math.min(1,p.received/p.size)*p.missing : 0;
          onProgress(done,files.length,{loaded:Math.min(total,loaded),total,phase});
        };
        // The walk below is what an entry costs when the cache is already warm: Chromium charges ~0.3 s for the batched
        // matches over 2178 entries (~0.46 s for a keys() listing, so that is no shortcut), every single entry, in front
        // of the first render and of the entry film. A record at markUrl names the exact pack a finished walk left in
        // this cache; while it still matches, a spread sample of entries stands in for the whole walk.
        const sig=fold([manifest.version,profile,files.length,total,parts.map(p=>p.sha256).join('')].join('|'));
        const markUrl=VERIFIED+profile, mark=await cache.match(markUrl);
        if(mark && mark.headers.get(MARKER)===sig) {
          const step=Math.max(1,Math.floor(files.length/16));
          let intact=true;
          for(let i=0;i<files.length && intact;i+=step) { check(); intact=!!await cache.match(files[i].url); }
          if(intact) { done=files.length; saved=total; progress(true); return; }
        }
        progress(true);
        for(let i=0;i<files.length;i+=20) {
          check();const batch=files.slice(i,i+20), hits=await Promise.all(batch.map(f=>cache.match(f.url)));
          batch.forEach((f,j)=>{if(hits[j]?.headers.get(MARKER)===f.sha256){present.add(f.url);saved+=f.size;done++;}});
          progress();
        }
        phase='downloading';progress(true);
        const jobs=parts.map(part=>({part,entries:part.items.map(i=>manifest.files[i])}))
          .map(job=>({...job,missing:job.entries.filter(f=>!present.has(f.url))})).filter(job=>job.missing.length);
        let cursor=0;
        async function download(part,state) {
          let lastError;
          for(let attempt=0;attempt<2;attempt++) {
            check();state.received=0;progress(true);
            const request=new AbortController();
            const abort=()=>request.abort(controller.signal.reason);
            controller.signal.addEventListener('abort',abort,{once:true});
            const timer=setTimeout(()=>request.abort(new DOMException(t('下载超时'),'TimeoutError')),90000);
            try {
              const response=await fetch(part.url,{mode:'cors',credentials:'omit',signal:request.signal});
              if(!response.ok) throw new Error(t('素材下载失败（{status}）', { status: response.status }));
              const bytes=new Uint8Array(part.size);let length=0;
              if(response.body) {
                const reader=response.body.getReader();
                while(true) {
                  const {done,value}=await reader.read();if(done)break;
                  if(length+value.byteLength>bytes.byteLength) throw new Error(t('素材分包长度不符'));
                  bytes.set(value,length);length+=value.byteLength;state.received=length;progress();
                }
              } else {
                const body=new Uint8Array(await response.arrayBuffer());
                if(body.byteLength!==bytes.byteLength)throw new Error(t('素材分包长度不符'));
                bytes.set(body);length=body.byteLength;state.received=length;progress();
              }
              if(length!==part.size || await digest(bytes)!==part.sha256)throw new Error(t('素材分包校验失败'));
              return bytes;
            } catch(error) {check();lastError=error;}
            finally {clearTimeout(timer);controller.signal.removeEventListener('abort',abort);request.abort();}
          }
          throw new Error(lastError?.name === 'TimeoutError'
            ? t('资源下载未完成，已校验的文件已保留；请重试。（网络超时）')
            : t('资源下载未完成，已校验的文件已保留；请重试。'));
        }
        async function worker() {
          while(cursor<jobs.length) {
            check();const {part,entries,missing}=jobs[cursor++];
            const state={received:0,size:part.size,missing:missing.reduce((n,f)=>n+f.size,0)};
            moving.set(part.url,state);
            const bytes=await download(part,state);let offset=0;
            for(const file of entries) {
              check();const body=bytes.slice(offset,offset+file.size);offset+=file.size;
              if(present.has(file.url))continue;
              if(await digest(body)!==file.sha256)throw new Error(t('素材文件校验失败'));
              await cache.put(file.url,new Response(body,{headers:{'Content-Type':file.mime,'Content-Length':String(file.size),[MARKER]:file.sha256,'Access-Control-Allow-Origin':'*'}}));
              present.add(file.url);saved+=file.size;done++;state.missing-=file.size;progress();
            }
            moving.delete(part.url);progress(true);
          }
        }
        await Promise.all(Array.from({length:Math.min(4,jobs.length)},()=>worker()));
        check();
        // only a walk that found every file leaves the record; a failed or abandoned one leaves none (and re-walks next time)
        if(done===files.length) await cache.put(markUrl,new Response(null,{headers:{[MARKER]:sig}}));
        progress(true);
      })().catch(error=>{controller.abort(error);throw error;}).finally(()=>{
        signal?.removeEventListener('abort',cancel);pending.delete(profile);
      });
      pending.set(profile,task);return task;
    }
    return {prepare,formatProgress};
  }
  window.__spCreateThemePreloader=create;
})();
