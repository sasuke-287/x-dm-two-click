(() => {
  function read(article,url) {
    if (article.querySelector?.('[data-testid="interstitial"],[data-testid="sensitiveMediaWarning"]') ||
        /センシティブな内容が含ま|閲覧注意|sensitive content|content warning/i.test(article.innerText || '')) return [];
    const images = new Map();
    for (const a of article.querySelectorAll('a[href*="/photo/"]')) {
      const match = a.pathname.match(/^\/[\w]+\/status\/(\d+)\/photo\/([1-4])$/);
      if (!match || match[1] !== DMShare.postId(url)) continue;
      const img = a.querySelector('img[src^="https://pbs.twimg.com/media/"]');
      if (!img || !img.getClientRects().length || img.closest('[aria-hidden="true"]') ||
          getComputedStyle(img).filter.includes('blur')) continue;
      let obscured=false;
      for (let el=img.parentElement; el && el!==article; el=el.parentElement) {
        const style=getComputedStyle(el);
        if (style.filter.includes('blur') || style.visibility==='hidden' || style.opacity==='0') {
          obscured=true;break;
        }
      }
      if (!obscured) images.set(match[2],img.src);
    }
    return [...images.values()];
  }
  globalThis.DMPhotos = {read};
  chrome.runtime.onMessage.addListener((msg,sender,reply) => {
    if (msg.type !== 'read-photos' || !DMShare.samePost(location.href,msg.url)) return;
    for (const article of document.querySelectorAll('article[data-testid="tweet"]')) {
      if (![...article.querySelectorAll('time')].some(t=>DMShare.samePost(t.closest('a')?.href,msg.url))) continue;
      const images = read(article,msg.url);
      if (images.length) reply({images});
      return;
    }
  });

  const panels = new Map();
  const hasMedia = a => !!a.querySelector('video,img[src*="/media/"],img[src*="/video_thumb/"],[data-testid="tweetPhoto"]');
  function hasWarning(a) {
    return [...a.querySelectorAll('button,[role="button"]')].some(b=>
      !/^(認証済みアカウント|Verified account)$/i.test(b.getAttribute('aria-label') || '')) ||
      /センシティブ|閲覧注意|sensitive content|content warning/i.test(a.innerText);
  }
  function blocked(status,a) {
    return /^(visibility|explicit-sensitive|media-warning|mismatch)\b/.test(status || '') || hasWarning(a);
  }
  globalThis.DMPhotos.blocked=blocked;
  function attach(a,url) {
    const host = document.createElement('div');
    a.after(host);
    const shadow = host.attachShadow({mode:'open'});
    const button = document.createElement('button');
    button.style.cssText='cursor:pointer;border:0;border-radius:14px;background:#1976b51a;color:#199bf0;font:13px system-ui;padding:5px 10px;margin:4px';
    button.hidden=true;
    button.title='この画面だけで画像を展開します';
    const box = document.createElement('div');
    box.style.cssText='display:grid;gap:3px;max-width:320px';
    shadow.append(box,button);
    const chat = location.href;
    const received=()=>globalThis.DMReceivedPhotos?.get(DMShare.postId(url));
    let signature='';
    function refresh() {
      const status=globalThis.DMReceivedPhotos?.status(DMShare.postId(url));
      button.title='この画面だけで画像を展開します。 1.2.4 / '+(status || '未受信');
      const groups=received();
      if (blocked(status,a)) {
        box.replaceChildren();
        signature='';
        button.hidden=true;
        return true;
      }
      if (!groups?.some(g=>g.images.length) || !host.isConnected ||
          chat!==location.href || a.href!==url || hasMedia(a)) return false;
      const next=JSON.stringify(groups);
      if (next!==signature) {
        signature=next;
        show(groups,'response');
      }
      return true;
    }
    panels.set(a,{host,url,chat,load,refresh});
    let loading=false;
    async function load() {
      if (loading || refresh() || box.children.length) return;
      loading=true;
      button.disabled=true;
      try {
        const result = await chrome.runtime.sendMessage({type:'photos',url});
        if (!host.isConnected || a.href!==url || chat!==location.href || hasMedia(a)) return;
        if (refresh()) return;
        if (!result?.images?.length) return;
        show([result],'lookup');
      } catch {if (!signature) button.textContent='再読み込みしてください';}
      finally {loading=false;button.disabled=false;}
    }
    function show(groups,source) {
      box.replaceChildren();
      button.hidden=false;
      box.dataset.source=source;
      button.textContent=box.hidden?'画像を表示':'画像を読み込み中…';
      for (const [depth,group] of groups.entries()) {
        if (!group.images.length) continue;
        const grid=document.createElement('div');
        grid.style.cssText='display:grid;gap:3px;grid-template-columns:repeat('+Math.min(2,group.images.length)+',minmax(0,1fr))';
        if (depth) {
          const label=document.createElement('span');
          label.textContent=depth===1?'引用元の画像':'引用元の画像（'+depth+'段目）';
          label.style.cssText='font:12px system-ui;color:#788895;grid-column:1/-1';
          grid.append(label);
        }
        box.append(grid);
        for (const src of group.images) {
          const img=document.createElement('img');
          img.referrerPolicy='no-referrer';
          img.alt=depth?'引用元の画像':'元投稿の画像';
          img.style.cssText='width:100%;max-height:420px;border-radius:10px;object-fit:contain';
          img.onerror=()=>{
            if (!img.isConnected) return;
            img.remove();
            if (!grid.querySelector('img')) grid.remove();
            if (!box.children.length) {signature='';button.textContent='画像を再読み込み';}
          };
          img.onload=()=>{if (img.isConnected && !box.hidden && img.naturalWidth) button.textContent='画像を閉じる';};
          grid.append(img);
          img.src=src;
        }
      }
    }
    button.onclick=e=>{
      e.preventDefault();e.stopPropagation();
      if (!e.isTrusted) return;
      if (!box.children.length) {button.textContent='画像を確認中…';load();return;}
      box.hidden=!box.hidden;
      box.style.display=box.hidden?'none':'grid';
      button.textContent=box.hidden?'画像を表示':'画像を閉じる';
    };
    load();
  }
  function scan() {
    for (const [a,p] of panels) {
      if (!a.isConnected || !p.host.isConnected || a.href!==p.url || location.href!==p.chat || hasMedia(a)) {
        p.host.remove();panels.delete(a);
      } else if (p.host.isConnected && hasWarning(a)) p.refresh();
    }
    if (document.hidden || !DMShare.conversation(location.href)) return;
    const list=DMShareDOM.one('[data-testid="dm-message-list"], [data-testid="DmActivityViewport"]');
    if (!list) return;
    for (const a of list.querySelectorAll('a[href*="/status/"]')) {
      if (panels.has(a) || !DMShare.post(a.href) || !a.getClientRects().length ||
          !a.querySelector('img') || hasMedia(a) || a.closest('button')) continue;
      attach(a,a.href);
    }
  }
  globalThis.document?.addEventListener('visibilitychange',()=>{
    if (document.hidden) return;
    scan();
    for (const panel of panels.values()) panel.load();
  });
  globalThis.DMPhotos.refresh=()=>{
    for (const panel of panels.values()) panel.refresh();
  };
  setInterval(scan,1500);
})();
