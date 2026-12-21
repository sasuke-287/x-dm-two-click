// Runs in the page world. Only inspect X's own GetPostById responses in DM views.
(() => {
  const validId = v => typeof v === 'string' && /^\d{1,22}$/.test(v);
  function request(raw) {
    try {
      if (!/^\/(?:i\/chat|messages)(?:\/|$)/.test(location.pathname)) return;
      const u = new URL(raw,location.href);
      if (!/^https:\/\/(?:api\.)?(?:x|twitter)\.com$/.test(u.origin) ||
          !/\/graphql\/[^/]+\/GetPostById\/?$/.test(u.pathname)) return;
      const v = JSON.parse(u.searchParams.get('variables') || '{}');
      const id = v.postId ?? v.post_id ?? v.tweetId ?? v.tweet_id ?? v.rest_id ?? v.restId ?? v.focalTweetId ?? v.id;
      if (id != null && !validId(id)) return;
      return {id,path:location.pathname};
    } catch {}
  }

  // Stay within one post. Never infer a parent's photos from its quoted post.
  function activeWarning(value) {
    if (!value) return false;
    if (typeof value!=='object') return true;
    return Object.entries(value).some(([key,flag])=>key!=='__typename' && activeWarning(flag));
  }
  function extract(data,expected,trace) {
    const groups = [];
    const seen = new Set();
    const skip = /^(?:user|author|creator|card|profile|community|conversation|reply|replies|recommendations?|advertiser|article|promoted|source_user|additional_media_info)(?:_|$)/i;
    function visit(root,level,expectedId) {
      if (!root || level>20) return;
      let id, blocked=false, advisory=false;
      // Prefer a post identifier over IDs belonging to entities, links or media.
      const node=root.post_by_id?.result ?? root.postById?.result ?? root.postResult?.result ?? root.post_result?.result ?? root.post?.result ??
        root.tweetResult?.result ?? root.tweet_results?.result ?? root.result ?? root.post ?? root;
      const primary=[node.rest_id,node.restId,node.post_id,node.postId,node.tweet_id,node.tweetId,
        node.legacy?.id_str,node.id_str,node.id].find(validId);
      id=primary;
      const images = new Map(), quotes=[];
      function walk(o,depth,path) {
        if (!o || typeof o!=='object' || depth>32) return;
        const kind = o.__typename || '';
        if (/User|Profile|Community|Card|Video|Gif/.test(kind) || /^(video|animated_gif)$/i.test(o.type)) return;
        // A general post label can coexist with an ordinary, visible photo.
        // Keep explicit media warnings and visibility gates separate.
        const mediaLabel=activeWarning(o.sensitive_media_warning) &&
          o.media_results?.result?.media_info?.original_img_url && !level;
        if (o.possibly_sensitive===true || mediaLabel) advisory=true;
        const gate=/Unavailable|Tombstone|Interstitial|WithVisibilityResults/.test(kind) ||
          o.interstitial || o.limitedActionResults?.interstitial ? 'visibility' :
          (!mediaLabel && activeWarning(o.sensitive_media_warning)) ? 'media-warning' :
          o.is_sensitive===true ? 'explicit-sensitive' : null;
        if (gate) {
          if (!level && !blocked) {trace.reason=gate;trace.field=path;}
          blocked=true;
          return;
        }
        const media = o.media_url_https || o.original_img_url || o.media_key || /Media|Photo|Image/.test(kind);
        if (!media && !id && depth<=4 && !/entities|media|binding|links/i.test(path)) {
          const candidate = o.rest_id ?? o.restId ?? o.post_id ?? o.postId ?? o.tweet_id ?? o.tweetId ?? o.id_str ?? o.id;
          if (validId(candidate) && (!expectedId || expectedId===candidate)) id=candidate;
        }
        for (const [k,v] of Object.entries(o)) {
          if (/^(?:quoted|quote)(?:_?(?:tweet|status|post|result|ref)|$)/i.test(k)) {
            if (v && typeof v==='object') quotes.push(v);
            continue;
          }
          if (skip.test(k) || /^retweeted/i.test(k)) continue;
          if (typeof v==='string' && /^(?:original_img_url|media_url_https|media_url|image_url|url)$/.test(k)) {
            const m=v.match(/^https:\/\/pbs\.twimg\.com\/media\/([\w-]+)(?:\.(?:jpg|jpeg|png|webp))?(?:\?[\w=&%-]+)?$/i);
            if (m && !blocked && !level && !trace.field) trace.field=path+'.'+k;
            if (m && images.size<4 && !images.has(m[1])) images.set(m[1],v);
          } else if (typeof v==='object') walk(v,depth+1,path+'.'+(/^(?:post|postResult|post_result|tweetResult|tweet_results|result|tweet|core|legacy|entities|media|extended_entities|attachments|photos|image|images|media_info|media_results|photo|original_info|url|urls|\d{1,3})$/.test(k)?k:'_'));
        }
      }
      walk(root,0,'data');
      if (!level) {
        trace.id=expectedId || id;
        if (!blocked) trace.reason=!id?'no-id':expectedId && id!==expectedId?'mismatch':images.size?(advisory?'matched-advisory':'matched'):'no-photo';
      }
      if (blocked || !id || (expectedId && id!==expectedId) || seen.has(id)) return;
      seen.add(id);
      groups.push({id,images:[...images.values()]});
      for (const quote of quotes) visit(quote,level+1);
    }
    visit(data,0,expected);
    return groups;
  }
  function publish(req,json) {
    if (location.pathname!==req.path) return;
    const trace={};
    const groups=extract(json?.data,req.id,trace);
    if (trace.id) document.dispatchEvent(new CustomEvent('xdm-photo-status',{detail:JSON.stringify(trace)}));
    if (!groups.some(g=>g.images.length)) return;
    document.dispatchEvent(new CustomEvent('xdm-post-photos',{detail:JSON.stringify(groups)}));
  }
  const fetchOriginal=window.fetch;
  window.fetch=function(...args) {
    const result=Reflect.apply(fetchOriginal,this,args);
    try {
      const req=request(args[0]?.url ?? args[0]);
      if (req) result.then(r=>r.ok && r.clone().json().then(j=>publish(req,j))).catch(()=>{});
    } catch {}
    return result;
  };
  const open=XMLHttpRequest.prototype.open;
  const handlers=new WeakMap();
  XMLHttpRequest.prototype.open=function(...args) {
    const result=Reflect.apply(open,this,args);
    try {
      if (handlers.has(this)) this.removeEventListener('load',handlers.get(this));
      const req=request(args[1]);
      if (req) {
        const capture=()=>{
          try {
            if (this.status===200) publish(req,this.responseType==='json'?this.response:JSON.parse(this.responseText));
          } catch {}
        };
        handlers.set(this,capture);
        this.addEventListener('load',capture,{once:true});
      }
    } catch {}
    return result;
  };
})();
