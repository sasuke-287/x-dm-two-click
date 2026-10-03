const form = document.querySelector('form');
const labelInput = document.querySelector('#label');
const destinationInput = document.querySelector('#destination');
const foregroundInput = document.querySelector('#foregroundTest');
const status = document.querySelector('#status');
document.querySelector('#diagnostic').addEventListener('click', async () => {
  const {lastDiagnostic: contentDiagnostic, lastQueueDiagnostic} = await chrome.storage.local.get(['lastDiagnostic', 'lastQueueDiagnostic']);
  const lastDiagnostic = contentDiagnostic || lastQueueDiagnostic;
  if (!lastDiagnostic) {status.textContent = '診断情報がありません。この版で停止したあとに保存してください。'; return;}
  const exported = {...lastDiagnostic, queueDiagnostic: lastQueueDiagnostic || null, export: {
    exportedAt: new Date().toISOString(), installedVersion: chrome.runtime.getManifest().version,
    capturedVersion: lastDiagnostic.version || null, capturedAt: lastDiagnostic.capturedAt || null,
    versionMismatch: lastDiagnostic.version !== chrome.runtime.getManifest().version,
    legacyRecord: lastDiagnostic.schemaVersion !== 2
  }};
  const url = URL.createObjectURL(new Blob([JSON.stringify(exported, null, 2)], {type: 'application/json'}));
  const a = document.createElement('a'); a.href = url; a.download = 'x-dm-diagnostic.json';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  status.textContent = '診断情報を保存しました。';
});
chrome.storage.local.get('lastResult').then(({lastResult}) => {
  if (lastResult) status.textContent = '直近の結果：' + lastResult.text;
});
chrome.storage.local.get(['label', 'destination', 'foregroundTest']).then(value => {
  foregroundInput.checked = value.foregroundTest === true;
  labelInput.value = value.label || '';
  destinationInput.value = value.destination || '';
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  const destination = DMShare.conversation(destinationInput.value.trim());
  const label = labelInput.value.trim();
  if (!destination || !label) {status.textContent = '表示名と、個別のDM会話URLを入力してください。'; return;}
  try {
    await chrome.storage.local.set({label, destination, foregroundTest: foregroundInput.checked});
    status.textContent = '保存しました。Xの投稿から共有できます。';
  } catch {status.textContent = '保存できませんでした。拡張を開き直してください。';}
});
