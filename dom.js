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
    all: selector => roots().flatMap(root => [...root.querySelectorAll(selector)]),
    one: selector => {
      for (const root of roots()) {const el = root.querySelector(selector); if (el) return el;}
      return null;
    }
  };
})();
