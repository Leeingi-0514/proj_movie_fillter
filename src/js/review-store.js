export const REVIEW_STORAGE_KEY = 'movieguard-reviews';

const CHOICES = Object.freeze({
  segmentsAppropriate: ['O', 'X'],
  filterStrength: ['약함', '적절함', '강함'],
  hardToUnderstand: ['O', 'X'],
  summaryHelpful: ['O', 'X', '미사용']
});
const TEXT_FIELDS = ['additionalScene', 'otherFeedback'];
const MAX_TEXT = 4000;
const CORRUPT_MESSAGE = '이 브라우저에 저장된 후기의 형식을 확인해 주세요. 기존 내용은 덮어쓰지 않았습니다.';

export function validateReviewAnswers(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('후기 응답을 확인해 주세요.');
  const result = {};
  for (const [name, choices] of Object.entries(CHOICES)) {
    if (!choices.includes(input[name])) throw new Error('필수 문항의 응답을 모두 선택해 주세요.');
    result[name] = input[name];
  }
  for (const name of TEXT_FIELDS) {
    const value = input[name] === undefined ? '' : input[name];
    if (typeof value !== 'string' || value.length > MAX_TEXT) throw new Error('추가 의견은 각 4,000자 이내의 글로 작성해 주세요.');
    result[name] = value.trim();
  }
  return result;
}

function validateStoredReview(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)
    || !(record.videoId === null || typeof record.videoId === 'string')
    || !(record.videoTitle === null || typeof record.videoTitle === 'string')
    || typeof record.submittedAt !== 'string' || !Number.isFinite(Date.parse(record.submittedAt))
    || (record.id !== undefined && (typeof record.id !== 'string' || !record.id))) throw new Error(CORRUPT_MESSAGE);
  try { validateReviewAnswers(record); } catch { throw new Error(CORRUPT_MESSAGE); }
  return record;
}

// Keep legacy records, including the old optional id and null-video records, unchanged.
export function readReviews(storage) {
  let raw;
  try { raw = storage.getItem(REVIEW_STORAGE_KEY); }
  catch { throw new Error('브라우저의 저장 공간에 접근하지 못했어요. 저장 공간 설정을 확인해 주세요.'); }
  if (raw === null) return [];
  let records;
  try { records = JSON.parse(raw); } catch { throw new Error(CORRUPT_MESSAGE); }
  if (!Array.isArray(records)) throw new Error(CORRUPT_MESSAGE);
  records.forEach(validateStoredReview);
  return records;
}

function reviewId() {
  return globalThis.crypto?.randomUUID?.() || `review-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function createReview(entry, answers, { id = reviewId(), now = new Date() } = {}) {
  if (!entry || typeof entry.id !== 'string' || !entry.id.trim()
    || typeof entry.title !== 'string' || !entry.title.trim()) throw new Error('후기를 작성할 영상을 먼저 선택해 주세요.');
  if (typeof id !== 'string' || !id) throw new Error('후기 식별자를 확인해 주세요.');
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('후기 작성 시간을 확인해 주세요.');
  return { id, videoId: entry.id, videoTitle: entry.title, submittedAt: now.toISOString(), ...validateReviewAnswers(answers) };
}

// A stable id makes retrying the same submission safe without losing older records.
export function appendReview(storage, record) {
  validateStoredReview(record);
  if (!record.id || !record.videoId || !record.videoTitle) throw new Error('후기를 작성할 영상을 먼저 선택해 주세요.');
  const records = readReviews(storage);
  const existing = records.find(item => item.id === record.id);
  if (existing) return existing;
  records.push(record);
  try { storage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(records)); }
  catch { throw new Error('후기를 저장하지 못했어요. 브라우저의 저장 공간 설정과 남은 용량을 확인해 주세요.'); }
  return record;
}

export function exportReviews(storage, { now = new Date() } = {}) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('내보내기 시간을 확인해 주세요.');
  return JSON.stringify({ exportedAt: now.toISOString(), storage: 'browser-local', reviews: readReviews(storage) }, null, 2);
}
