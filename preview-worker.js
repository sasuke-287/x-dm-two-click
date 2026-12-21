(() => {
  const key = (chat,url) => 'photo:' + DMShare.conversation(chat) + ':' + DMShare.postId(url);
  const clean = photos => (Array.isArray(photos) ? photos : []).filter(s =>
    typeof s === 'string' && /^https:\/\/pbs\.twimg\.com\/media\/[\w.-]+(?:\?[\w=&%-]+)?$/.test(s)).slice(0,4);
  async function remember(chat,url,photos) {
    const images = clean(photos);
    if (images.length) await chrome.storage.session.set({[key(chat,url)]: images});
  }
  async function lookup(message,sender) {
    const url = DMShare.post(message.url);
    if (!url) return {};
    const k = key(sender.url,url);
    const images = (await chrome.storage.session.get(k))[k];
    if (images) return {images};
    const readTab = async id => {
      const response = await chrome.tabs.sendMessage(id,{type:'read-photos',url}).catch(()=>null);
      return clean(response?.images);
    };
    // Never close or activate a tab that belongs to the user.
    if (sender.tab && chrome.tabs.query) {
      const tabs = await chrome.tabs.query({windowId:sender.tab.windowId,
        url:'https://x.com/*/status/'+DMShare.postId(url)+'*'});
      for (const existing of tabs) {
        if (!DMShare.samePost(existing.url,url) || existing.discarded) continue;
        const photos = await readTab(existing.id);
        if (photos.length) {
          await remember(sender.url,url,photos);
          return {images:photos};
        }
      }
    }
    return {};
  }
  globalThis.DMPreview = {remember,lookup};
})();
