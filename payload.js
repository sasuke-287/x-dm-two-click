(() => {
  globalThis.DMSharePayload = {
    card(composer, target) {
      const links = [...(composer?.querySelectorAll('a[href]') || [])].filter(a => DMShare.postId(a.href));
      const previews = [...(composer?.querySelectorAll('[data-testid="dm-composer-attachment-preview"]') || [])];
      if (!previews.length) return {valid: links.length > 0 && links.every(a => DMShare.samePost(a.href, target)), root: null};
      if (previews.length !== 1 || previews[0].children.length !== 1) return {valid: false, root: null};
      const item = previews[0].children[0];
      if (!links.length || links.some(a => !item.contains(a))) return {valid: false, root: null};
      const depth = node => {let n = 0; while (node !== item && node) {node = node.parentElement; n++;} return n;};
      const minimum = Math.min(...links.map(depth));
      const outer = links.filter(a => depth(a) === minimum);
      // The outer card's link is shallower than its quoted cards, at any quote depth.
      if (outer.length !== 1 || !DMShare.samePost(outer[0].href, target)) return {valid: false, root: null};
      const root = outer[0].parentElement;
      if (root === item || root.parentElement !== item || links.some(a => !root.contains(a))) return {valid: false, root: null};
      return {valid: true, root};
    }
  };
})();
