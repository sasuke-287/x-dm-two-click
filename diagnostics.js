(() => {
  // Only fixed categories and HTML tag names leave the page; no attribute values or text.
  globalThis.captureDMStructure = (targetURL) => {
    const selectors = {
      input: '[data-testid="dmComposerTextInput"], [data-testid="dm-composer-textarea"]',
      composer: '[data-testid="dm-composer-form"], [data-testid="dmComposer"]',
      send: '[data-testid="dmComposerSendButton"], [data-testid="dm-composer-send-button"]',
      tweet: '[data-testid="tweet"]',
      postChip: '[data-testid="composer-post-chip"]',
      preview: '[data-testid="dm-composer-attachment-preview"]',
      photo: '[data-testid="tweetPhoto"]',
      attachments: '[data-testid="attachments"], [data-testid="dmComposerAttachments"]',
      removeMedia: '[data-testid="removeMedia"]'
    };
    const inputs = [...DMShareDOM.all(selectors.input)];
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
    const count = selector => {
      const nodes = [...DMShareDOM.all(selector)];
      return {total: nodes.length, visible: nodes.filter(el => el.getClientRects().length > 0).length};
    };
    const path = location.pathname;
    const pageKind = /\/i\/chat\/pin/.test(path) ? 'chat-pin' : /login|flow/.test(path) ? 'login-or-flow' : /^\/i\/chat\//.test(path) ? 'chat' : /^\/messages/.test(path) ? 'messages' : path === '/home' ? 'home' : 'other';
    const generic = [...DMShareDOM.all('textarea, [contenteditable="true"], [role="textbox"]')];
    const controls = generic.slice(0, 12).map(el => ({
      tag: ['TEXTAREA','INPUT','DIV','SPAN'].includes(el.tagName) ? el.tagName.toLowerCase() : 'other',
      knownInput: el.matches(selectors.input), visible: el.getClientRects().length > 0,
      disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true', readOnly: !!el.readOnly,
      editable: el.isContentEditable === true, hasText: !!(typeof el.value === 'string' ? el.value : el.textContent || '').trim(),
      inForm: !!el.closest('form'), inKnownComposer: !!el.closest(selectors.composer)
    }));
    return {schemaVersion: 2, version: chrome.runtime.getManifest().version, contentBuild: '1.0.4', capturedAt: new Date().toISOString(),
      page: {openShadowRootCount: DMShareDOM.roots().length - 1, kind: pageKind, readyState: document.readyState, visibility: document.visibilityState, focused: document.hasFocus()},
      counts: {postChips: count(selectors.postChip), previews: count(selectors.preview), knownInputs: count(selectors.input), composers: count(selectors.composer), sendButtons: count(selectors.send),
        textareas: count('textarea'), editable: count('[contenteditable="true"]'), textboxes: count('[role="textbox"]'),
        passwordInputs: count('input[type="password"]'), dialogs: count('[role="dialog"]'), alerts: count('[role="alert"]'),
        progress: count('[role="progressbar"]'), frames: count('iframe'), messageLists: count('[data-testid="dm-message-list"], [data-testid="DmActivityViewport"]')},
      genericControls: controls, genericControlsTruncated: generic.length > 12, inputCount: inputs.length, trees: inputs.slice(0, 3).map(input => {
      let root = input.closest(selectors.composer) || input.parentElement;
      // Include surrounding preview siblings without reading message text.
      if (root?.parentElement) root = root.parentElement;
      return walk(root);
    }), limitReached: remaining <= 0};
  };
})();
