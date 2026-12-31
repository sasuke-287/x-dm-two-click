(() => {
  // Search accessible shadow trees without modifying X's DOM or reading message text.
  const roots = () => {
    const found = [document];
    for (let i = 0; i < found.length; i++) {
      for (const el of found[i].querySelectorAll('*')) {
        if (el.shadowRoot) found.push(el.shadowRoot);
      }
    }
    return found;
  };
  globalThis.DMShareDOM = {
    roots,
    postURL(article) {
      const urls = new Set();
      for (const node of article.querySelectorAll('time, a[id$="-time"], a[aria-current="page"][data-base-ui-tooltip-trigger]')) {
        if (node.closest('article') !== article) continue;
        const url = DMShare.post(node.closest('a')?.href);
        if (url) urls.add(url);
      }
      return urls.size === 1 ? [...urls][0] : null;
    },
    actions(article) {
      const own = el => el.closest('article') === article;
      const shares = [...article.querySelectorAll('button[aria-label="共有"], button[aria-label="Share"]')].filter(own);
      if (shares.length === 1) {
        // Some action rows have no group role when the post has no reactions.
        for (let row = shares[0].parentElement; row && row !== article; row = row.parentElement) {
          if (row.querySelectorAll('button').length >= 3 && !row.querySelector('a[id$="-time"], time, article')) return row;
        }
      }
      if (article.matches('article[data-testid="tweet"]')) {
        return [...article.querySelectorAll('[role="group"]')].find(own);
      }
      return null;
    },
    all: selector => roots().flatMap(root => [...root.querySelectorAll(selector)]),
    one: selector => {
      for (const root of roots()) {const el = root.querySelector(selector); if (el) return el;}
      return null;
    }
  };
})();
