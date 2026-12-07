'use strict';
const frame = document.querySelector('#app');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const results = [];
const marker = '[MovieGuard regression QA] neutral browser test';
let started = 0;
function check(name, pass, detail = '') {
  const item = { name, pass: Boolean(pass), detail };
  results.push(item);
  const li = document.createElement('li'); li.dataset.pass = String(item.pass);
  li.textContent = `${item.pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`;
  document.querySelector('#results').appendChild(li);
  if (!item.pass) throw new Error(name + (detail ? `: ${detail}` : ''));
}
async function until(predicate, label, timeout = 6000) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    try { if (predicate()) return; } catch { /* Wait while a child document is replaced. */ }
    await sleep(40);
  }
  throw new Error(`대기 시간 초과: ${label}`);
}
const doc = () => frame.contentDocument;
const video = () => doc().querySelector('#video');
async function navigate(path, ready) {
  const loaded = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`페이지 로딩 실패: ${path}`)), 10000);
    frame.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
  });
  frame.src = path;
  await loaded;
  if (ready) await until(() => ready(doc()), path);
}
async function afterNavigation(action, ready, label) {
  const loaded = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`화면 이동 실패: ${label}`)), 10000);
    frame.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
  });
  action(); await loaded;
  if (ready) await until(() => ready(doc()), label);
}
const listReady = child => child.querySelector('#catalogContent')?.getAttribute('aria-busy') === 'false';
const playerReady = child => child.querySelector('#video')?.readyState >= 1 && !child.querySelector('#playToggle')?.disabled;
const reviewReady = child => !child.querySelector('#reviewForm button[type="submit"]')?.disabled;
async function seek(time) {
  const current = video(); current.currentTime = time;
  await until(() => !current.seeking && Math.abs(current.currentTime - time) < .08, `영상 위치 ${time}`);
  await sleep(80);
}
async function filter(mode) {
  const pressed = doc().querySelector('[data-filter][aria-pressed="true"]');
  if (!mode) pressed?.click();
  else if (pressed?.dataset.filter !== mode) doc().querySelector(`[data-filter="${mode}"]`).click();
  await sleep(100);
}
async function waitSummaryEnd() {
  await until(() => doc().querySelector('#skipSummary').hidden, '3초 요약 종료', 5000);
  await sleep(100);
}
function readReviews() {
  const value = localStorage.getItem('movieguard-reviews');
  const rows = value === null ? [] : JSON.parse(value);
  if (!Array.isArray(rows)) throw new Error('이 테스트 주소에 저장된 후기 형식이 올바르지 않습니다.');
  return rows;
}
function choose(name, value) {
  doc().querySelector(`label:has(input[name="${name}"][value="${value}"])`).click();
}
function keyOn(target, key) {
  target.focus();
  target.dispatchEvent(new frame.contentWindow.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

document.querySelector('#run').onclick = async () => {
  document.querySelector('#run').disabled = true;
  const status = document.querySelector('#result'); status.textContent = '검사 중'; status.dataset.pass = 'pending';
  started = performance.now();
  try {
    const catalog = (await (await fetch('/data/videos.json', { cache: 'no-store' })).json()).videos;
    const counts = { horror: 3, violence: 2, sexual: 2 };
    for (const [theme, expected] of Object.entries(counts)) {
      await navigate('/index.html', child => child.querySelectorAll('.movie-card[data-theme]').length === 3);
      await afterNavigation(() => doc().querySelector(`.movie-card[data-theme="${theme}"]`).click(), listReady, `${theme} 테마 선택`);
      check(`${theme} 테마 버튼이 해당 영상 목록으로 이동`, new URL(frame.contentWindow.location.href).searchParams.get('theme') === theme);
      const cards = [...doc().querySelectorAll('#videoList .video-card')];
      check(`${theme} 영상 목록 개수`, cards.length === expected && doc().querySelector('#listMessage').hidden, String(cards.length));
      for (const poster of doc().querySelectorAll('#videoList img')) {
        poster.scrollIntoView({ block: 'center' });
        await until(() => poster.complete && poster.naturalWidth > 0, `${theme} 포스터 표시`);
      }
      check(`${theme} 포스터가 모두 로딩됨`, [...doc().querySelectorAll('#videoList img')].every(img => img.complete && img.naturalWidth > 0));
      const href = cards[0].href;
      await afterNavigation(() => cards[0].click(), playerReady, `${theme} 영상 선택`);
      check(`${theme} 영상 카드가 재생 화면으로 이동`, new URL(frame.contentWindow.location.href).pathname === new URL(href).pathname && new URL(frame.contentWindow.location.href).searchParams.get('video') === new URL(href).searchParams.get('video') && new URL(frame.contentWindow.location.href).searchParams.get('v') === doc().documentElement.dataset.appRevision);
    }
    for (const entry of catalog) {
      await navigate(`/player.html?video=${encodeURIComponent(entry.id)}`, playerReady);
      check(`등록 영상 준비: ${entry.id}`, video().readyState >= 1 && video().duration > 0 && doc().querySelector('#videoTitle').textContent === entry.title);
    }
    await navigate('/videos.html?theme=unknown-test', listReady);
    check('잘못된 테마는 오류 대신 선택 안내를 표시', doc().querySelectorAll('.video-card').length === 0 && !doc().querySelector('#listMessage').hidden);
    await navigate('/videos.html', listReady);
    check('테마 미선택 시 선택 안내를 표시', doc().querySelectorAll('.video-card').length === 0 && !doc().querySelector('#listMessage').hidden);
    await navigate('/player.html?video=unknown-test', child => !child.querySelector('#pageMessage')?.hidden);
    check('잘못된 영상은 안내하고 재생 버튼을 차단', doc().querySelector('#playToggle').disabled && doc().querySelector('#pageMessage').textContent.length > 0);
    await navigate('/review.html?video=unknown-test', child => child.querySelector('#loading')?.hidden);
    check('잘못된 후기 영상 ID는 제출을 차단', doc().querySelector('#reviewForm button[type="submit"]').disabled && !doc().querySelector('#pageMessage').hidden);
    await navigate('/review.html', child => child.querySelector('#loading')?.hidden);
    check('영상 ID 없는 후기는 제출을 차단', doc().querySelector('#reviewForm button[type="submit"]').disabled && !doc().querySelector('#pageMessage').hidden);

    await navigate('/player.html?video=gonjiam', playerReady);
    await filter(null); video().pause(); video().muted = false; await seek(3);
    await filter('blur');
    check('블러와 장면 요약을 구간 안에서 표시', video().classList.contains('blurred') && !doc().querySelector('#summaryCaption').hidden && doc().querySelector('#summaryCaption').textContent === '첫 번째 장면 요약');
    await seek(13.3);
    check('블러와 요약을 구간 종료 시 해제', !video().classList.contains('blurred') && doc().querySelector('#summaryCaption').hidden);
    await filter('mute'); await seek(3);
    check('음소거 구간에 들어오면 소리를 끔', video().muted);
    doc().querySelector('#muteToggle').click(); await sleep(120); await seek(4);
    check('사용자가 소리를 켜면 현재 구간에서 유지', !video().muted);
    await seek(14.2); check('다음 음소거 구간은 다시 적용', video().muted);
    await seek(16); check('음소거 구간 종료 후 자동 해제', !video().muted);
    await seek(3); await filter('both');
    check('결합 필터는 블러와 음소거를 함께 적용', video().classList.contains('blurred') && video().muted);
    await filter(null);
    check('선택한 필터를 해제하면 원본 상태로 복원', !video().classList.contains('blurred') && !video().muted && doc().querySelector('#summaryCaption').hidden);
    video().muted = true; await sleep(80); await filter('mute'); await seek(16);
    check('사용자가 미리 켠 음소거는 필터 종료 후 유지', video().muted);
    video().muted = false; await filter(null); await seek(2);
    const slider = doc().querySelector('#seek');
    keyOn(slider, 'ArrowRight'); await until(() => !video().seeking); await sleep(100);
    check('재생 막대 방향키 오른쪽은 정확히 5초 이동', Math.abs(video().currentTime - 7) < .08);
    keyOn(slider, 'ArrowLeft'); await until(() => !video().seeking); await sleep(100);
    check('재생 막대 방향키 왼쪽은 정확히 5초 이동', Math.abs(video().currentTime - 2) < .08);
    await seek(0); keyOn(slider, 'ArrowLeft'); await sleep(100);
    check('뒤로 이동은 영상 시작을 넘지 않음', video().currentTime === 0);
    await seek(video().duration - .1); keyOn(slider, 'ArrowRight'); await until(() => !video().seeking); await sleep(100);
    check('앞으로 이동은 영상 끝을 넘지 않음', Math.abs(video().currentTime - video().duration) < .08);

    await seek(3); const frozen = video().currentTime; const holdStart = performance.now(); await filter('skip');
    check('스킵은 검은 화면에 요약을 표시하고 영상을 정지', !doc().querySelector('#skipSummary').hidden && video().paused && frame.contentWindow.getComputedStyle(doc().querySelector('#skipSummary')).backgroundColor === 'rgb(0, 0, 0)' && doc().querySelector('#skipSummaryText').textContent === '첫 번째 장면 요약');
    await sleep(1800);
    check('3초가 되기 전까지 위치를 유지', !doc().querySelector('#skipSummary').hidden && Math.abs(video().currentTime - frozen) < .08);
    await waitSummaryEnd();
    check('소수점 종료 13.1초 스킵이 완료되고 정지 상태 유지', Math.abs(video().currentTime - 13.1) < .08 && video().paused && performance.now() - holdStart >= 2800);
    await seek(14.2); await waitSummaryEnd();
    check('소수점 종료 15.8초 스킵이 완료됨', Math.abs(video().currentTime - 15.8) < .08 && video().paused);
    await filter(null); await seek(1); video().muted = true; await video().play(); await seek(3); await filter('skip');
    check('재생 중 진입한 스킵은 잠시 정지', video().paused && !doc().querySelector('#skipSummary').hidden);
    await waitSummaryEnd();
    check('원래 재생 중이었다면 스킵 뒤 재생을 재개', !video().paused && video().currentTime >= 13.1 - .08);
    video().pause(); await filter(null); await seek(1); await video().play(); await seek(3); await filter('skip');
    await filter('blur'); await sleep(3100);
    check('스킵 도중 방식 변경은 타이머를 취소하고 재생 복원', doc().querySelector('#skipSummary').hidden && !video().paused && video().currentTime < 12);
    video().pause(); await filter(null); await seek(3); await filter('skip'); await seek(18);
    check('스킵 중 구간 밖으로 이동하면 요약 취소', doc().querySelector('#skipSummary').hidden && video().paused && Math.abs(video().currentTime - 18) < .08);
    await filter(null); await seek(1); await video().play(); await seek(3); await filter('skip'); await filter(null);
    check('스킵 중 필터 끄기는 요약 취소와 재생 복원', doc().querySelector('#skipSummary').hidden && !video().paused);
    video().pause();

    const link = doc().querySelector('#reviewLink');
    await afterNavigation(() => link.click(), reviewReady, '재생 화면에서 후기 이동');
    check('후기 화면에 영상 ID와 제목 전달', new URL(frame.contentWindow.location.href).searchParams.get('video') === 'gonjiam' && doc().querySelector('#movieTitle').textContent === '곤지암');
    const previousCount = readReviews().length;
    doc().querySelector('#reviewForm button[type="submit"]').click(); await sleep(100);
    check('필수 응답 없는 후기 제출은 차단', !doc().querySelector('#reviewForm').hidden && readReviews().length === previousCount);
    choose('segmentsAppropriate','O'); choose('filterStrength','적절함'); choose('hardToUnderstand','X'); choose('summaryHelpful','미사용');
    doc().querySelector('[name="otherFeedback"]').value = marker;
    doc().querySelector('#reviewForm button[type="submit"]').click(); await sleep(100);
    const saved = readReviews(); const own = saved[saved.length - 1];
    check('후기가 선택한 영상과 응답을 브라우저에 저장', saved.length === previousCount + 1 && own.videoId === 'gonjiam' && own.summaryHelpful === '미사용' && own.otherFeedback === marker && !doc().querySelector('#success').hidden);
    doc().querySelector('#reviewForm').dispatchEvent(new frame.contentWindow.Event('submit', { bubbles:true, cancelable:true }));
    check('반복 제출이 같은 후기를 중복 저장하지 않음', readReviews().length === saved.length);
    doc().querySelector('#writeAgain').click(); await sleep(80);
    check('후기 다시 작성은 입력을 초기화하고 저장 내역 유지', !doc().querySelector('#reviewForm').hidden && !doc().querySelector('input:checked') && readReviews().length === saved.length);
    await navigate('/review.html?video=gonjiam', reviewReady);
    check('후기는 페이지 재방문 후에도 유지', readReviews().some(item => item.id === own.id && item.videoId === 'gonjiam' && item.otherFeedback === marker));
    check('JSON 내보내기 버튼과 재생 복귀 링크 제공', !doc().querySelector('#exportReviews').disabled && doc().querySelector('#backLink').href.includes('player.html?video=gonjiam'));
    const elapsed = Math.round(performance.now() - started);
    status.textContent = `${results.length} / ${results.length} PASS · ${elapsed}ms`; status.dataset.pass = 'true';
  } catch (error) {
    status.textContent = `FAIL · ${error.message}`; status.dataset.pass = 'false'; console.error(error);
  } finally {
    document.querySelector('#report').textContent = JSON.stringify({ pass:status.dataset.pass === 'true', elapsedMs:Math.round(performance.now()-started), cases:results },null,2);
  }
};


async function inspectMetadata(entry) {
  return new Promise(resolve => {
    const media = document.createElement('video');
    let finished = false;
    const finish = result => {
      if (finished) return; finished = true; clearTimeout(timer);
      media.removeEventListener('loadedmetadata', loaded); media.removeEventListener('error', failed);
      media.removeAttribute('src'); media.load(); resolve(result);
    };
    const loaded = () => finish({ id:entry.id, src:entry.src, pass:Number.isFinite(media.duration) && media.duration > 0 && media.videoWidth > 0 && media.videoHeight > 0,
      duration:media.duration, width:media.videoWidth, height:media.videoHeight });
    const failed = () => finish({ id:entry.id, src:entry.src, pass:false, error:media.error?.message || `MediaError ${media.error?.code || 'unknown'}` });
    const timer = setTimeout(() => finish({ id:entry.id, src:entry.src, pass:false, error:'metadata timeout after 8 seconds' }),8000);
    media.addEventListener('loadedmetadata',loaded); media.addEventListener('error',failed);
    media.preload = 'metadata'; media.muted = true;
    media.src = new URL(entry.src,'http://127.0.0.1:8000/').href; media.load();
  });
}
document.querySelector('#auditMedia').onclick = async () => {
  const button = document.querySelector('#auditMedia'), status = document.querySelector('#mediaStatus');
  button.disabled = true; status.textContent = '메타데이터 확인 중'; status.dataset.pass = 'pending';
  const rows = [];
  try {
    const catalog = (await (await fetch('/data/videos.json',{cache:'no-store'})).json()).videos;
    for (const entry of catalog) {
      const row = await inspectMetadata(entry); rows.push(row);
      const li = document.createElement('li'); li.dataset.pass = String(row.pass);
      li.textContent = `${row.pass ? 'PASS' : 'FAIL'} ${row.id} · ${row.pass ? `${row.duration.toFixed(3)}s / ${row.width}×${row.height}` : row.error}`;
      document.querySelector('#mediaResults').appendChild(li);
    }
    status.dataset.pass = String(rows.every(row => row.pass));
    status.textContent = `${rows.filter(row=>row.pass).length} / ${rows.length} metadata PASS`;
  } catch (error) { status.dataset.pass='false'; status.textContent=`FAIL · ${error.message}`; }
  finally { document.querySelector('#mediaReport').textContent=JSON.stringify({pass:status.dataset.pass==='true',origin:'http://127.0.0.1:8000',rendered:false,played:false,videos:rows},null,2); }
};
