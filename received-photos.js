// Isolated world. Buffer early replies until the DM card is mounted.
(() => {
  const records=new Map();
  const key=id=>location.pathname+'#'+id;
  const valid=s=>typeof s==='string' && /^https:\/\/pbs\.twimg\.com\/media\/[\w-]+(?:\.(?:png|jpe?g|webp))?(?:\?[\w=&%-]+)?$/i.test(s);
  const status=new Map();
  globalThis.DMReceivedPhotos={get:id=>records.get(key(id)),status:id=>status.get(key(id))};
  document.addEventListener('xdm-photo-status',event=>{
    try {
      if (typeof event.detail!=='string' || event.detail.length>512) return;
      const {id,reason,field}=JSON.parse(event.detail);
      if (!/^\d{1,22}$/.test(id) || !/^[a-z-]+$/.test(reason) || (field && !/^[\w.]+$/.test(field))) return;
      status.set(key(id),reason+(field?' '+field:''));
      if (status.size>300) status.delete(status.keys().next().value);
      globalThis.DMPhotos?.refresh?.();
    } catch {}
  });
  document.addEventListener('xdm-post-photos',event=>{
    try {
      if (typeof event.detail!=='string' || event.detail.length>32768) return;
      const groups=JSON.parse(event.detail);
      if (!Array.isArray(groups) || !groups.length || groups.length>21 ||
          groups.some(g=>typeof g.id!=='string' || !/^\d{1,22}$/.test(g.id) ||
          !Array.isArray(g.images) || g.images.length>4 || !g.images.every(valid))) return;
      for (let n=0;n<groups.length;n++) {
        const k=key(groups[n].id);
        records.delete(k);
        records.set(k,groups.slice(n));
        if (records.size>300) records.delete(records.keys().next().value);
      }
      globalThis.DMPhotos?.refresh?.();
    } catch {}
  });
})();
