(() => {
  // Only fixed categories and HTML tag names leave the page; no attribute values or text.
  globalThis.captureDMStructure = (targetURL) => {
    const selectors = {
      input: '[data-testid="dmComposerTextInput"], [data-testid="dm-composer-textarea"]',
      composer: '[data-testid="dm-composer-form"], [data-testid="dmComposer"]',
      send: '[data-testid="dmComposerSendButton"], [data-testid="dm-composer-send-button"]',
      tweet: '[data-testid="tweet"]',
      photo: '[data-testid="tweetPhoto"]',
      attachments: '[data-testid="attachments"], [data-testid="dmComposerAttachments"]',
      removeMedia: '[data-testid="removeMedia"]'
    };
    const inputs = [...document.querySelectorAll(selectors.input)];
    let remaining = 350;
    const walk = (el, depth = 0) => {
      if (!el || remaining-- <= 0) return null;
      const result = {
        tag: el.tagName.toLowerCase(),
        kind: Object.entries(selectors).filter(([, s]) => el.matches(s)).map(([k]) => k),
        visible: el.getClientRects().length > 0,
        attributes: ['href', 'role', 'data-testid', 'aria-label', 'contenteditable', 'disabled'].filter(a => el.hasAttribute(a)),
        link: el.hasAttribute('href') ? (/\/status\/\d+/.test(el.getAttribute('href') || '') ? 'post-link' : 'other-link') : null,
        role: ['link', 'button', 'textbox', 'group', 'form'].find(r => el.getAttribute('role') === r) || null,
        sendLabel: /^(?:Send|Send message|送信|メッセージを送信)$/i.test((el.getAttribute('aria-label') || '').trim()),
        explicitSubmit: el.getAttribute('type') === 'submit',
        matchesTargetPost: el.hasAttribute('href') && !!targetURL ? DMShare.samePost(el.href, targetURL) : false
      };
      if (el.matches(selectors.input)) result.hasText = !!(typeof el.value === 'string' ? el.value : el.textContent).trim();
      if (depth < 12) result.children = [...el.children].slice(0, 60).map(child => walk(child, depth + 1)).filter(Boolean);
      else result.truncated = el.children.length > 0;
      return result;
    };
    return {version: '1.0.0', inputCount: inputs.length, trees: inputs.slice(0, 3).map(input => {
      let root = input.closest(selectors.composer) || input.parentElement;
      // Include surrounding preview siblings without reading message text.
      if (root?.parentElement) root = root.parentElement;
      return walk(root);
    }), limitReached: remaining <= 0};
  };
})();
