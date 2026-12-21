importScripts('core.js', 'preview-worker.js');
let serialTail = Promise.resolve();
const serial = fn => {const p = serialTail.then(fn); serialTail = p.catch(() => {}); return p;};
const ALARM = 'dmshare-timeout';
let lastStartError = '';
const same = (a, b) => a.destination === b.destination && DMShare.samePost(a.url, b.url);
async function notify(job, text, status) {
  await chrome.storage.local.set({lastResult: {text, at: Date.now()}});
  try {await chrome.tabs.sendMessage(job.sourceTabId, {type: 'result', text, status});} catch {}
}
async function cancelPending(reason) {
  const {pendingJobs = []} = await chrome.storage.session.get('pendingJobs');
  await chrome.storage.session.set({pendingJobs: []});
  for (const job of pendingJobs) await notify(job, `${reason} 順番待ちの共有を取り消しました：${job.url}`, 'cancelled');
}
async function closeOwned(job) {
  if (!job || job.touched) return false;
  try {
    const tab = await chrome.tabs.get(job.tabId);
    if ((!tab.active || job.foreground) && DMShare.sameConversation(tab.url, job.destination)) {await chrome.tabs.remove(tab.id); return true;}
  } catch {}
  return false;
}
async function startNext(previous) {
  lastStartError = '';
  const {activeJob, pendingJobs = []} = await chrome.storage.session.get(['activeJob', 'pendingJobs']);
  if (activeJob || !pendingJobs.length) return false;
  const queued = pendingJobs[0];
  let tab, reuse = false;
  if (previous && !previous.touched && previous.destination === queued.destination && previous.foreground === queued.foreground) {
    try {
      const candidate = await chrome.tabs.get(previous.tabId);
      if ((!candidate.active || queued.foreground) && DMShare.sameConversation(candidate.url, queued.destination)) {tab = candidate; reuse = true;}
    } catch {}
  }
  if (!reuse && previous) await closeOwned(previous);
  let stage = 'タブ作成';
  try {
    if (!tab) tab = await chrome.tabs.create({url: queued.destination, active: queued.foreground === true, windowId: queued.windowId});
    stage = 'ジョブ保存';
    const job = {...queued, tabId: tab.id, at: Date.now(), touched: false, reused: reuse};
    await chrome.storage.session.set({activeJob: job, pendingJobs: pendingJobs.slice(1)});
    stage = 'タイムアウト監視の登録';
    await chrome.alarms.create(ALARM, {when: job.at + 150000});
    stage = reuse ? '作業タブとの通信' : '会話ページへの移動';
    if (reuse) {
      const response = await chrome.tabs.sendMessage(tab.id, {type: 'wake'});
      if (!response?.ok) throw Error('作業タブと通信できませんでした。');
    }
    stage = '開始通知';
    await notify(job, `順番が来たので共有を開始しました：${job.url}`, 'started');
    return true;
  } catch (error) {
    const reason = String(error?.message || error).replace(/(?:https?|chrome-extension):\/\/[^\s"'<>]+/g, '[URL]').slice(0, 400);
    lastStartError = `作業タブの準備に失敗しました（${stage}）：${reason}`;
    await Promise.allSettled([
      chrome.storage.session.remove('activeJob'),
      chrome.alarms.clear(ALARM),
      chrome.storage.local.set({lastDiagnostic: {schemaVersion: 2, version: chrome.runtime.getManifest().version, capturedAt: new Date().toISOString(), phase: 'worker-start', stage, reason}})
    ]);
    try {await cancelPending(lastStartError);} catch {}
    try {await notify(queued, `${lastStartError} 自動再送はしません。`, 'unknown');} catch {}
    return false;
  }
}
async function finish(job, status, detail) {
  try {
    const {pendingJobs = []} = await chrome.storage.session.get('pendingJobs');
    await chrome.storage.local.set({lastQueueDiagnostic: {
      schemaVersion: 2, version: chrome.runtime.getManifest().version, capturedAt: new Date().toISOString(),
      phase: 'queue-finish', outcome: status, reason: String(detail || '').replace(/(?:https?|chrome-extension):\/\/[^\s"'<>]+/g, '[URL]').slice(0, 500),
      elapsedMs: Date.now() - job.at, pendingCount: pendingJobs.length,
      claimed: !!job.claimed, sendAuthorized: !!job.attempted, touched: !!job.touched,
      foreground: !!job.foreground, reused: !!job.reused
    }});
  } catch {}

  if (status === 'accepted') {
    try {
      const tab = await chrome.tabs.get(job.tabId);
      if ((tab.active && !job.foreground) || !DMShare.sameConversation(tab.url, job.destination)) {status = 'unknown'; detail = '作業タブの状態が変わりました。';}
    } catch {status = 'unknown'; detail = '作業タブを確認できませんでした。';}
  }
  await chrome.storage.session.remove('activeJob');
  await chrome.alarms.clear(ALARM);
  if (status !== 'accepted' || job.touched) {
    await notify(job, `${detail || '送信結果が不明です。'} 作業タブを確認してください。自動再送はしません。`, 'unknown');
    await cancelPending('前の共有が完了しなかったため、');
    return;
  }
  await notify(job, `送信操作を受付：${job.url}`, 'accepted');
  const {pendingJobs = []} = await chrome.storage.session.get('pendingJobs');
  if (pendingJobs.length) await startNext(job);
  else await closeOwned(job);
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  // A preview lookup can take several seconds. Never hold the send queue.
  if (message.type === 'photos') {
    if (!sender.tab || sender.frameId !== 0 || !DMShare.conversation(sender.url)) return;
    DMPreview.lookup(message, sender).then(reply, () => reply({}));
    return true;
  }
  serial(async () => {
    if (!sender.tab || sender.frameId !== 0 || !/^https:\/\/(x\.com|twitter\.com)\//.test(sender.url || '')) throw Error('Xのタブから操作してください。');
    if (message.type === 'settings') {await chrome.runtime.openOptionsPage(); return {ok: true};}
    if (message.type === 'share') {
      const {destination, label, foregroundTest} = await chrome.storage.local.get(['destination', 'label', 'foregroundTest']);
      const target = DMShare.conversation(destination), url = DMShare.post(message.url);
      if (!target || !url || target !== message.destination) throw Error('設定が変更されました。もう一度確認してください。');
      const {activeJob, pendingJobs = [], attempts = []} = await chrome.storage.session.get(['activeJob', 'pendingJobs', 'attempts']);
      const entry = {id: crypto.randomUUID(), url, destination: target, label, foreground: foregroundTest === true, sourceTabId: sender.tab.id, windowId: sender.tab.windowId};
      if ((activeJob && same(activeJob, entry)) || pendingJobs.some(j => same(j, entry))) throw Error('この投稿は送信中、または順番待ちです。');
      if (attempts.some(j => same(j, entry) && Date.now() - j.at < 600000)) throw Error('この投稿は直近10分以内に送信を試みています。DMの結果を確認してください。');
      if (pendingJobs.length >= 50) throw Error('順番待ちは最大50件です。完了までお待ちください。');
      await chrome.storage.session.set({pendingJobs: [...pendingJobs, entry]});
      if (message.photos?.length) DMPreview.remember(target, url, message.photos).catch(() => {});
      if (!activeJob) {
        if (!await startNext()) throw Error(lastStartError || '作業タブを準備できませんでした。');
        return {ok: true, text: '共有を開始しました。'};
      }
      return {ok: true, text: `順番待ちに追加しました（待機中${pendingJobs.length + 1}件）。`};
    }
    const {activeJob: job} = await chrome.storage.session.get('activeJob');
    if (!job || job.tabId !== sender.tab.id) return {};
    if (message.type === 'claim') {
      if (job.claimed || job.touched || Date.now() - job.at > 70000 || !DMShare.sameConversation(sender.url, job.destination)) return {};
      await chrome.storage.session.set({activeJob: {...job, claimed: true}});
      return {job};
    }
    if (message.jobId !== job.id) return {};
    if (message.type === 'authorize-send') {
      if (!job.claimed || job.attempted || job.touched || Date.now() - job.at > 70000 || !DMShare.sameConversation(sender.url, job.destination)) return {error: '送信を中止しました。'};
      const tab = await chrome.tabs.get(job.tabId);
      if ((tab.active && !job.foreground) || !DMShare.sameConversation(tab.url, job.destination)) return {error: '作業タブが操作されたため停止しました。'};
      const {attempts = []} = await chrome.storage.session.get('attempts');
      await chrome.storage.session.set({activeJob: {...job, attempted: true}, attempts: [...attempts.filter(j => Date.now() - j.at < 600000), {url: job.url, destination: job.destination, at: Date.now()}]});
      return {ok: true};
    }
    if (message.type === 'done') {
      const accepted = job.attempted && message.status === 'accepted' && DMShare.sameConversation(sender.url, job.destination);
      await finish(job, accepted ? 'accepted' : 'unknown', typeof message.detail === 'string' ? message.detail.slice(0, 300) : '');
      return {ok: true};
    }
    return {};
  }).then(reply, error => reply({error: error.message}));
  return true;
});
chrome.tabs.onActivated.addListener(({tabId}) => serial(async () => {
  const {activeJob} = await chrome.storage.session.get('activeJob');
  if (activeJob?.tabId === tabId && !activeJob.foreground) {
    await chrome.storage.session.set({activeJob: {...activeJob, touched: true}});
    try {await chrome.tabs.sendMessage(tabId, {type: 'cancel'});} catch {}
  }
}));
chrome.tabs.onRemoved.addListener(tabId => serial(async () => {
  const {activeJob} = await chrome.storage.session.get('activeJob');
  if (activeJob?.tabId === tabId) await finish(activeJob, 'unknown', '作業タブが閉じられました。');
}));
chrome.alarms.onAlarm.addListener(alarm => serial(async () => {
  if (alarm.name !== ALARM) return;
  const {activeJob} = await chrome.storage.session.get('activeJob');
  if (activeJob && Date.now() >= activeJob.at + 150000) {
    try {await chrome.tabs.sendMessage(activeJob.tabId, {type: 'cancel'});} catch {}
    await finish(activeJob, 'unknown', activeJob.attempted ? '送信許可後の結果を確認できませんでした。送信済みの可能性があります。' : '送信前の準備が時間切れになりました。');
  }
}));
