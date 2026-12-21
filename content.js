(() => {
  let config = {};
  let busy = false;
  let cancelled = false;
  let running = false;
  const claimWork = () => chrome.runtime.sendMessage({type: 'claim'}).then(result => {if (result?.job) send(result.job);}).catch(() => {});
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message.type === 'wake') {reply({ok: !running}); if (!running) claimWork(); return;}
    if (message.type === 'cancel') cancelled = true;
    if (message.type === 'result') notice(message.text);
  });
  const hosts = new WeakMap();
  const visible = el => el && el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  function notice(text) {
    let host = document.querySelector('[data-dmshare-notice]');
    if (!host) {
      host = document.createElement('div'); host.dataset.dmshareNotice = '1';
      host.style.cssText = 'position:fixed;bottom:24px;right:24px;z-index:2147483647;max-width:360px;';
      const shadow = host.attachShadow({mode: 'open'});
      const p = document.createElement('p'); p.setAttribute('role', 'status');
      p.style.cssText = 'font:14px/1.7 system-ui;background:#152536;color:white;border:1px solid #64d8e8;border-radius:12px;margin:0;padding:16px 44px 16px 16px;box-shadow:0 4px 24px #0006;';
      const close = document.createElement('button');
      close.type = 'button'; close.textContent = '×';
      close.setAttribute('aria-label', '通知を閉じる'); close.title = '通知を閉じる';
      close.style.cssText = 'position:absolute;top:6px;right:6px;width:30px;height:30px;border:0;border-radius:6px;background:transparent;color:white;font:24px/1 system-ui;cursor:pointer;';
      // Dismissing the notice must not count as interacting with the DM composer.
      host.addEventListener('pointerdown', event => event.stopPropagation());
      close.addEventListener('click', event => {event.preventDefault(); event.stopPropagation(); host.remove();});
      shadow.append(p, close); hosts.set(host, p); document.documentElement.append(host);
    }
    hosts.get(host).textContent = text;
  }
  function postURL(article) {
    // The timestamp identifies the outer post instead of a quoted post's link.
    const time = [...article.querySelectorAll('time')].find(t => t.closest('article') === article);
    return DMShare.post(time?.closest('a')?.href);
  }
  function scan() {
    for (const article of document.querySelectorAll('article[data-testid="tweet"]')) {
      if (hosts.get(article)?.isConnected || !postURL(article)) continue;
      const group = article.querySelector('[role="group"]');
      if (!group) continue;
      const host = document.createElement('span');
      const shadow = host.attachShadow({mode: 'open'});
      const style = document.createElement('style');
      style.textContent = 'button{font:600 12px system-ui;color:#1d9bf0;background:transparent;border:1px solid #536471;border-radius:18px;padding:6px 10px;cursor:pointer;white-space:nowrap;margin:3px}button:hover,button:focus-visible{background:#1d9bf022}button[data-armed]{color:#0f1419;background:#64d8e8}button:disabled{opacity:.5}';
      const button = document.createElement('button'); button.type = 'button'; button.textContent = 'DM共有';
      shadow.append(style, button); group.after(host); hosts.set(article, host);
      let armed = null; let timer;
      const reset = () => {armed = null; delete button.dataset.armed; button.textContent = 'DM共有'; clearTimeout(timer);};
      button.addEventListener('click', async event => {
        event.preventDefault(); event.stopPropagation();
        if (!event.isTrusted || busy) return;
        const url = postURL(article);
        if (!url) {reset(); return;}
        if (!config.destination) {await chrome.runtime.sendMessage({type: 'settings'}); return;}
        const now = Date.now();
        if (!DMShare.confirmed(armed, url, config.destination, now)) {
          if (armed && now - armed.at < 500) return;
          armed = {url, destination: config.destination, at: now};
          button.dataset.armed = '1'; button.textContent = `${config.label} に送信？`;
          clearTimeout(timer); timer = setTimeout(reset, 5000); return;
        }
        const destination = armed.destination;
        reset(); busy = true; button.disabled = true;
        try {
          const result = await chrome.runtime.sendMessage({type: 'share', url, destination, photos: globalThis.DMPhotos?.read(article, url) || []});
          notice(result.error || result.text || '裏のタブで共有しています。結果はここに表示します。');
        } catch {notice('拡張を再読み込みした場合は、Xのページも再読み込みしてください。');}
        finally {busy = false; button.disabled = false;}
      });
      button.addEventListener('keydown', e => {if (e.key === 'Escape') reset();});
    }
  }
  async function send(job) {
    if (running) return;
    running = true; cancelled = false;
    let interrupted = false;
    let outcome = 'unknown';
    let sendClickedAt = null;
    let sendMethod = null;
    let receiptState = null;
    let receiptObserver;
    let detail = '送信結果を確認できませんでした。';
    let diagnosticPhase = 'wait-input';
    let readiness = {elapsedMs: 0, candidates: 0, payload: false, enabled: false};
    const abort = event => {
      if (event.target?.closest?.('[data-dmshare-notice]')) return;
      if (event.isTrusted) interrupted = true;
    };
    document.addEventListener('pointerdown', abort, true);
    document.addEventListener('keydown', abort, true);
    const check = () => {
      if (interrupted || cancelled) throw Error('作業タブの操作または中止を検出しました。');
      if (!DMShare.sameConversation(location.href, job.destination)) throw Error('会話URLが変わったため停止しました。');
      if (sendClickedAt !== null) {
        if (Date.now() - sendClickedAt > 45000) throw Error('送信操作後、送信完了の表示を確認できませんでした。送信済みの可能性があります。');
      } else if (Date.now() - job.at > 75000) throw Error('送信ボタンを押す前に準備が時間切れになりました。');
    };
    try {
      notice(`${job.label} への共有を準備しています。完了まで画面を操作しないでください。`);
      let input, sendButton, enterInput;
      const currentInput = () => {
        const inputs = [...DMShareDOM.all('[data-testid="dmComposerTextInput"], [data-testid="dm-composer-textarea"]')].filter(visible);
        return inputs.length === 1 ? inputs[0] : null;
      };
      const read = () => input instanceof HTMLTextAreaElement ? input.value : input?.textContent || '';
      const composerElement = () => input?.closest('[data-testid="dm-composer-form"], [data-testid="dmComposer"]') || input?.parentElement?.parentElement;
      const postLinks = () => [...(composerElement()?.querySelectorAll('a[href]') || [])].filter(a => DMShare.postId(a.href));
      const sendCandidates = () => {
        const composer = composerElement();
        if (!composer) return [];
        const known = [...composer.querySelectorAll('[data-testid="dmComposerSendButton"], [data-testid="dm-composer-send-button"]')].filter(visible);
        if (known.length) return known;
        return [...composer.querySelectorAll('button')].filter(el => visible(el) && (
          /^(?:Send|Send message|送信|メッセージを送信)$/i.test((el.getAttribute('aria-label') || '').trim()) ||
          el.getAttribute('type') === 'submit'
        ));
      };
      const cardState = () => DMSharePayload.card(composerElement(), job.url);
      const targetCard = () => cardState().valid;
      const validPayload = () => !!input && (read().trim() === job.url || (read().trim() === '' && targetCard()));
      const checkAttachments = (allowTarget = false) => {
        const composer = input?.closest('[data-testid="dm-composer-form"], [data-testid="dmComposer"]') || input?.parentElement?.parentElement;
        if (!composer) throw Error('入力欄の範囲を確認できないため停止しました。');
        const links = postLinks();
        if (links.length && (!allowTarget || !targetCard())) throw Error('既存または別の投稿カードがあるため停止しました。');
        const cardRoot = allowTarget ? cardState().root : null;
        const previews = [...composer.querySelectorAll('[data-testid="dm-composer-attachment-preview"]')];
        if (previews.some(el => el.children.length > 0) && (!allowTarget || !targetCard())) throw Error('既存または別の添付カードがあるため停止しました。');
        const attachments = [...composer.querySelectorAll('[data-testid="attachments"], [data-testid="dmComposerAttachments"], [data-testid="tweetPhoto"], video, [data-testid="removeMedia"]')];
        if (attachments.some(el => !allowTarget || !(cardRoot?.contains(el) || links.some(a => DMShare.samePost(a.href, job.url) && a.contains(el))))) throw Error('添付ファイルの状態を確認できないため停止しました。');
      };
      let emptySince = 0, ready = false;
      for (let i = 0; i < 60; i++) {
        check();
        const next = currentInput();
        if (next !== input) {input = next; emptySince = 0;}
        if (input) {
          if (read().trim()) throw Error('既存の下書きがあるため停止しました。');
          checkAttachments();
          if (input.disabled || input.readOnly || input.getAttribute('aria-disabled') === 'true') emptySince = 0;
          else {
            if (!emptySince) emptySince = Date.now();
            if (Date.now() - emptySince >= (job.reused ? 400 : 1600)) {ready = true; break;}
          }
        } else emptySince = 0;
        await new Promise(r => setTimeout(r, 400));
      }
      if (!ready) throw Error('空のDM入力欄が安定しません。ログイン・PIN入力・読み込み状態を確認してください。');
      diagnosticPhase = 'insert-payload';
      check(); input.focus();
      if (input instanceof HTMLTextAreaElement) {
        // Use the browser editing path so framework state observes an actual edit.
        input.setSelectionRange(0, input.value.length);
        const inserted = document.execCommand('insertText', false, job.url);
        if (!inserted) throw Error('ブラウザの編集機能で本文を入力できませんでした。自動で入力し直しません。');
      } else if (input.isContentEditable) {
        const selection = getSelection(); const range = document.createRange();
        range.selectNodeContents(input); selection.removeAllRanges(); selection.addRange(range);
        if (!document.execCommand('insertText', false, job.url)) throw Error('本文を入力できませんでした。');
      } else throw Error('未対応の入力欄です。');
      await new Promise(r => setTimeout(r, 0));
      check();
      diagnosticPhase = 'wait-send-ready';
      const waitStarted = Date.now();
      const waitUntil = Math.min(waitStarted + 30000, job.at + 60000);
      let payloadSince = null;
      while (Date.now() < waitUntil) {
        check();
        input = currentInput();
        if (input && read().trim() && read().trim() !== job.url) throw Error('入力した本文が変わったため停止しました。');
        const buttons = sendCandidates();
        if (!validPayload()) payloadSince = null;
        else if (payloadSince === null) payloadSince = Date.now();
        readiness = {elapsedMs: Date.now() - waitStarted, candidates: buttons.length, payload: validPayload(), enabled: buttons.length === 1 && !buttons[0].disabled && buttons[0].getAttribute('aria-disabled') !== 'true'};
        if (validPayload() && buttons.length === 1 && !buttons[0].disabled && buttons[0].getAttribute('aria-disabled') !== 'true') {sendButton = buttons[0]; break;}
        const form = composerElement();
        if (buttons.length === 0 && payloadSince !== null && Date.now() - payloadSince >= 1500 && input instanceof HTMLTextAreaElement && !input.disabled && !input.readOnly && form?.tagName === 'FORM' && form.matches('[data-testid="dm-composer-form"]')) {enterInput = input; break;}
        await new Promise(r => setTimeout(r, 250));
      }
      if (!visible(input) || !validPayload()) throw Error('本文または投稿カードのURLを確認できませんでした。');
      if (!enterInput && (!visible(sendButton) || sendButton.disabled || sendButton.getAttribute('aria-disabled') === 'true')) throw Error(`投稿は入力できましたが、送信ボタンの準備待ちが時間切れになりました（候補${readiness.candidates}件・${readiness.enabled ? '有効' : '未準備'}）。`);
      checkAttachments(true);
      diagnosticPhase = 'prepare-receipt';
      let list = DMShareDOM.one('[data-testid="dm-message-list"], [data-testid="DmActivityViewport"]');
      if (!list) throw Error('送信結果を確認するメッセージ一覧が見つかりません。');
      const showLatest = () => {
        const scroller = DMShareDOM.one('[data-testid="dm-message-scroller"]');
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      };
      showLatest();
      await new Promise(r => setTimeout(r, 2000));
      check();
      list = DMShareDOM.one('[data-testid="dm-message-list"], [data-testid="DmActivityViewport"]');
      if (!list) throw Error('メッセージ一覧の読み込みが完了しませんでした。');
      const rowSelector = '[data-testid^="message-"], [data-testid="messageEntry"]';
      const matching = (elements, requireVisible = true) => elements.filter(el => {
        const id = el.getAttribute('data-testid') || '';
        const messageRow = /^message-[0-9a-f-]{36}$/i.test(id);
        if (!messageRow && !id.startsWith('message-text-') && id !== 'messageEntry') return false;
        const text = el.textContent.trim();
        const hasURL = text === job.url || [...el.querySelectorAll('a[href]')].some(a => DMShare.samePost(a.href, job.url));
        if (messageRow) return hasURL && (!requireVisible || visible(el)) && el.classList.contains('justify-end');
        const r = el.getBoundingClientRect(), p = list.getBoundingClientRect();
        return hasURL && r.width > 0 && p.width > 0 && r.left - p.left > p.right - r.right + 8;
      });
      const matches = () => matching([...list.querySelectorAll(rowSelector)]);
      const receiptRow = el => el.closest?.('[data-send-status]') || el;
      const receiptId = el => {
        const row = receiptRow(el);
        return row.getAttribute('data-message-id') || row.getAttribute('data-testid');
      };
      // IDs, not rendered text: previews can update without representing a new send.
      const before = new Set(matching([...list.querySelectorAll(rowSelector)], false).map(receiptId));
      const observedSent = new Map();
      const capture = root => {
        if (sendClickedAt === null || !root?.querySelectorAll) return;
        const elements = [...root.querySelectorAll(rowSelector)];
        if (root.matches?.(rowSelector)) elements.unshift(root);
        for (const el of matching(elements, false)) {
          const row = receiptRow(el), id = receiptId(el);
          if (id && !before.has(id) && row.getAttribute('data-send-status') === 'sent') observedSent.set(id, row);
        }
      };
      // Virtualized rows can mount and disappear between polling intervals.
      receiptObserver = new MutationObserver(records => {
        for (const record of records) {
          capture(record.target?.closest?.('[data-testid^="message-"]') || record.target);
          for (const node of record.addedNodes || []) capture(node);
          for (const node of record.removedNodes || []) capture(node);
        }
      });
      receiptObserver.observe(list, {childList: true, subtree: true, attributes: true, attributeFilter: ['data-send-status', 'href']});
      let observedList = list;
      diagnosticPhase = 'authorize-send';
      const authorized = await chrome.runtime.sendMessage({type: 'authorize-send', jobId: job.id});
      if (!authorized.ok) throw Error(authorized.error || '送信許可の有効期限が切れました。');
      check();
      input = currentInput();
      checkAttachments(true);
      const finalButtons = sendCandidates();
      if (enterInput) {
        if (input !== enterInput || input.disabled || input.readOnly || finalButtons.length !== 0) throw Error('送信直前に入力欄が変わったため停止しました。');
      } else if (finalButtons.length !== 1 || finalButtons[0] !== sendButton || !visible(sendButton) || sendButton.disabled || sendButton.getAttribute('aria-disabled') === 'true') throw Error('送信直前にボタンが変わったため停止しました。');
      if (!visible(input) || !validPayload()) throw Error('送信直前に入力状態が変わりました。');
      diagnosticPhase = 'dispatch-send';
      sendClickedAt = Date.now();
      if (enterInput) {
        sendMethod = 'enter';
        enterInput.focus();
        const options = {key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true};
        enterInput.dispatchEvent(new KeyboardEvent('keydown', options));
        enterInput.dispatchEvent(new KeyboardEvent('keyup', options));
      } else {sendMethod = 'button'; sendButton.click();} // One mechanism once. Never retry after an attempt.
      diagnosticPhase = 'wait-composer-clear';
      let clearedSince = null;
      while (Date.now() - sendClickedAt < 45000) {
        check();
        showLatest();
        list = DMShareDOM.one('[data-testid="dm-message-list"], [data-testid="DmActivityViewport"]');
        input = currentInput();
        const cleared = !!input && read().trim() === '' && postLinks().length === 0;
        if (cleared) {if (clearedSince === null) clearedSince = Date.now();}
        else clearedSince = null;
        if (!list) {
          if (clearedSince !== null && Date.now() - clearedSince >= 3000) {outcome = 'accepted'; break;}
          await new Promise(r => setTimeout(r, 400)); continue;
        }
        if (list !== observedList) {
          receiptObserver.disconnect();
          receiptObserver.observe(list, {childList: true, subtree: true, attributes: true, attributeFilter: ['data-send-status', 'href']});
          observedList = list;
        }
        capture(list);
        const fresh = matches().find(el => receiptId(el) && !before.has(receiptId(el))) || [...observedSent.values()].find(el => el.getAttribute('data-send-status') === 'sent');
        const row = fresh && receiptRow(fresh);
        const sendStatus = row?.getAttribute('data-send-status');
        if (sendStatus === 'failed' || sendStatus === 'error') throw Error('対象メッセージが送信失敗と表示されています。');
        if (clearedSince !== null && Date.now() - clearedSince >= 3000) {outcome = 'accepted'; break;}
        const pending = row?.querySelector('[role="progressbar"], [data-testid*="pending"], [data-testid*="failed"], [data-testid*="retry"]');
        input = currentInput();
        const composerClear = !!input && read().trim() === '' && postLinks().length === 0;
        receiptState = {newMatchingRow: !!fresh, observedSentCount: observedSent.size, renderedMatchCount: matches().length, status: ['sent','sending','pending','failed','error'].includes(sendStatus) ? sendStatus : sendStatus ? 'other' : 'absent', composerClear};
        await new Promise(r => setTimeout(r, 400));
      }
      if (outcome !== 'accepted') throw Error('送信操作後、入力欄とカードの消去を確認できませんでした。送信済みの可能性があります。');
      notice('送信操作を受付。入力欄とカードの消去を3秒確認しました。');
    } catch (error) {
      detail = sendClickedAt !== null && !error.message.includes('送信済みの可能性')
        ? `送信操作後の確認ができませんでした。送信済みの可能性があります。${error.message}`
        : error.message;
      try {await chrome.storage.local.set({lastDiagnostic: {...captureDMStructure(job.url), phase: diagnosticPhase, reason: String(detail).replace(/(?:https?|chrome-extension):\/\/[^\s"'<>]+/g, '[URL]').slice(0, 500), elapsedMs: Date.now() - job.at, sameConversation: DMShare.sameConversation(location.href, job.destination), foreground: job.foreground === true, reused: job.reused === true, interrupted, cancelled, readiness, sendAttempted: sendClickedAt !== null, sendMethod, receiptState}});} catch {}
      notice(`${detail} タブを残します。拡張の設定から診断情報を保存できます。自動再送はしません。`);
    }
    finally {
      receiptObserver?.disconnect();
      document.removeEventListener('pointerdown', abort, true);
      document.removeEventListener('keydown', abort, true);
      running = false;
      await chrome.runtime.sendMessage({type: 'done', jobId: job.id, status: outcome, detail});
    }
  }
  chrome.storage.local.get(['destination', 'label']).then(value => {config = value; scan();});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') chrome.storage.local.get(['destination', 'label']).then(value => {config = value;});
  });
  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true; setTimeout(() => {scheduled = false; scan();}, 250);
  }).observe(document.documentElement, {childList: true, subtree: true});
  claimWork();
})();
