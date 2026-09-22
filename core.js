(function (root) {
  const api = {
    conversation(raw) {
      try {
        const u = new URL(raw);
        if (u.protocol !== 'https:' || !['x.com', 'twitter.com'].includes(u.hostname) || u.port || u.username || u.password) return null;
        const path = decodeURIComponent(u.pathname);
        if (!/^\/(?:messages|i\/chat)\/(?:[0-9]+(?:[-:][0-9]+)?|g[0-9]+)\/?$/.test(path)) return null;
        return 'https://x.com' + path.replace(/\/$/, '');
      } catch { return null; }
    },
    sameConversation(a, b) {
      const x = api.conversation(a), y = api.conversation(b);
      return Boolean(x && y && x.split('/').pop().replace(':', '-') === y.split('/').pop().replace(':', '-'));
    },
    post(raw) {
      try {
        const u = new URL(raw);
        if (u.protocol !== 'https:' || !['x.com', 'twitter.com'].includes(u.hostname) || u.port || u.username || u.password) return null;
        const m = u.pathname.match(/^\/([A-Za-z0-9_]+)\/status\/(\d+)\/?$/);
        return m ? `https://x.com/${m[1]}/status/${m[2]}` : null;
      } catch { return null; }
    },
    postId(raw) {
      try {
        const u = new URL(raw);
        if (u.protocol !== 'https:' || !['x.com', 'twitter.com'].includes(u.hostname) || u.port || u.username || u.password) return null;
        return u.pathname.match(/^\/(?:[A-Za-z0-9_]+\/status|i\/web\/status)\/(\d+)\/?$/)?.[1] || null;
      } catch {return null;}
    },
    samePost(a, b) {const id = api.postId(a); return !!id && id === api.postId(b);},
    confirmed(armed, url, destination, now) {
      return Boolean(armed && armed.url === url && armed.destination === destination && now - armed.at >= 500 && now - armed.at < 5000);
    }
  };
  root.DMShare = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
