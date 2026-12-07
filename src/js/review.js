import { loadCatalog } from './catalog.js?v=web-fix-20261130-2';
import { createReview, appendReview, exportReviews } from './review-store.js?v=web-fix-20261130-2';

const form = document.querySelector('#reviewForm');
const success = document.querySelector('#success');
const message = document.querySelector('#pageMessage');
const submitButton = form.querySelector('button[type="submit"]');
const videoId = new URLSearchParams(window.location.search).get('video');
let entry = null, ready = false, writing = false, submitted = false, pending = null;

function setFormEnabled(enabled) {
  form.querySelectorAll('input, textarea, button[type="submit"]').forEach(control => { control.disabled = !enabled; });
}
function showMessage(text) { message.textContent = text; message.hidden = false; }
function playerUrl() { return entry ? `player.html?video=${encodeURIComponent(entry.id)}&v=${document.documentElement.dataset.appRevision}` : 'index.html'; }
setFormEnabled(false);

form.addEventListener('submit', event => {
  event.preventDefault();
  if (writing || submitted) return;
  if (!ready || !entry) { showMessage('홈에서 영상을 선택한 뒤 후기를 작성해 주세요.'); return; }
  if (!form.reportValidity()) return;
  writing = true; submitButton.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(form));
    pending = createReview(entry, data, pending ? { id: pending.id } : undefined);
    appendReview(localStorage, pending);
    submitted = true; message.hidden = true; form.hidden = true; success.hidden = false; success.focus();
  } catch (error) { showMessage(error.message || '후기를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.'); }
  finally { writing = false; submitButton.disabled = submitted || !ready; }
});

document.querySelector('#writeAgain').addEventListener('click', () => {
  if (!ready || writing) return;
  submitted = false; pending = null; form.reset(); success.hidden = true; form.hidden = false; message.hidden = true;
  setFormEnabled(true); form.querySelector('input').focus();
});

document.querySelector('#exportReviews').addEventListener('click', () => {
  try {
    const json = exportReviews(localStorage), payload = JSON.parse(json);
    if (!payload.reviews.length) { showMessage('이 브라우저에 저장된 후기가 아직 없습니다.'); return; }
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `movieguard-reviews-${new Date().toISOString().slice(0, 10)}.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    document.querySelector('#exportStatus').textContent = `이 브라우저에 저장된 후기 ${payload.reviews.length}개를 내보냈습니다.`;
  } catch (error) { showMessage(error.message || '후기를 내보내지 못했어요.'); }
});

async function init() {
  if (!videoId) {
    document.querySelector('#loading').hidden = true;
    showMessage('후기를 작성할 영상이 선택되지 않았어요. 홈에서 영상을 선택한 뒤 재생 화면의 후기 버튼을 눌러 주세요.');
    return;
  }
  try {
    const videos = await loadCatalog();
    entry = videos.find(video => video.id === videoId);
    if (!entry) throw new Error('후기를 작성할 영상을 찾지 못했어요. 홈에서 영상을 다시 선택해 주세요.');
    document.title = `${entry.title} 필터링 후기 — 무비가드`;
    document.querySelector('#movieTitle').textContent = entry.title;
    document.querySelector('#backLink').href = playerUrl(); document.querySelector('#watchAgain').href = playerUrl();
    ready = true; setFormEnabled(true);
    document.querySelector('#loading').hidden = true;
  } catch (error) {
    showMessage(window.location.protocol === 'file:' ? '로컬 웹 서버로 페이지를 열어 주세요.' : error.message);
    document.querySelector('#loading').hidden = true;
  }
}

init();
