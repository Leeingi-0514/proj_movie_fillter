import test from 'node:test';
import assert from 'node:assert/strict';
import { REVIEW_STORAGE_KEY, validateReviewAnswers, createReview, readReviews, appendReview, exportReviews } from '../src/js/review-store.js';

const entry = { id: 'dp', title: 'DP' };
const answers = { segmentsAppropriate: 'O', filterStrength: '적절함', hardToUnderstand: 'X', summaryHelpful: '미사용', additionalScene: '', otherFeedback: '' };
const now = new Date('2026-11-30T01:02:03.000Z');
function storage(raw = null) {
  return { raw, writes: 0,
    getItem(key) { assert.equal(key, REVIEW_STORAGE_KEY); return this.raw; },
    setItem(key, value) { assert.equal(key, REVIEW_STORAGE_KEY); this.writes++; this.raw = value; }
  };
}
const record = (id = 'review-1') => createReview(entry, answers, { id, now });

test('a complete review preserves the selected video, responses, time and identifier', () => {
  const review = record();
  assert.equal(review.id, 'review-1'); assert.equal(review.videoId, 'dp'); assert.equal(review.videoTitle, 'DP');
  assert.equal(review.submittedAt, now.toISOString()); assert.equal(review.summaryHelpful, '미사용');
});

test('all required answers must be present and use their exact allowed choices', () => {
  for (const name of ['segmentsAppropriate', 'filterStrength', 'hardToUnderstand', 'summaryHelpful']) {
    assert.throws(() => validateReviewAnswers({ ...answers, [name]: undefined }), /필수/);
    assert.throws(() => validateReviewAnswers({ ...answers, [name]: 'unknown' }), /필수/);
  }
  assert.throws(() => createReview(null, answers), /영상/);
  assert.throws(() => createReview({ id: '', title: 'DP' }, answers), /영상/);
});

test('optional feedback is normalized as text while unrecognized form fields are excluded', () => {
  const parsed = validateReviewAnswers({ ...answers, additionalScene: '  1:20 장면\n다음 의견  ', otherFeedback: '<script>literal text</script>', videoId: 'unexpected' });
  assert.equal(parsed.additionalScene, '1:20 장면\n다음 의견');
  assert.equal(parsed.otherFeedback, '<script>literal text</script>');
  assert.equal(parsed.videoId, undefined);
  assert.throws(() => validateReviewAnswers({ ...answers, otherFeedback: {} }), /글/);
  assert.throws(() => validateReviewAnswers({ ...answers, additionalScene: 'a'.repeat(4001) }), /4,000/);
});

test('saved reviews round trip and appending preserves prior movies and answers', () => {
  const store = storage();
  assert.deepEqual(readReviews(store), []);
  appendReview(store, record());
  const second = createReview({ id: 'gonjiam', title: '곤지암' }, { ...answers, summaryHelpful: 'O' }, { id: 'review-2', now });
  appendReview(store, second);
  assert.deepEqual(readReviews(store), [record(), second]);
  assert.equal(store.writes, 2);
});

test('retrying an identical submission id never creates a second stored review', () => {
  const store = storage();
  appendReview(store, record()); appendReview(store, record());
  assert.equal(readReviews(store).length, 1); assert.equal(store.writes, 1);
});

test('legacy records without ids or with historical null video values are preserved on append', () => {
  const old = { ...record(), videoId: null, videoTitle: null, summaryHelpful: 'X', legacyNote: 'keep this field' };
  delete old.id;
  const original = JSON.stringify([old]); const store = storage(original);
  assert.deepEqual(readReviews(store), [old]); assert.equal(store.raw, original);
  appendReview(store, record('new-review'));
  assert.deepEqual(JSON.parse(store.raw)[0], old); assert.equal(readReviews(store).length, 2);
});

test('malformed, non-array, or invalid saved records are never silently replaced', () => {
  for (const raw of ['not-json', '{}', 'null', '[null]', JSON.stringify([{ ...record(), summaryHelpful: 'unknown' }]), JSON.stringify([{ ...record(), submittedAt: 'bad-date' }])]) {
    const store = storage(raw);
    assert.throws(() => appendReview(store, record('next')), /덮어쓰지/);
    assert.equal(store.raw, raw); assert.equal(store.writes, 0);
  }
});

test('read access denial is surfaced as a storage error rather than an empty history', () => {
  const store = { getItem() { throw new Error('blocked'); } };
  assert.throws(() => readReviews(store), /접근/);
});

test('a failed storage write keeps the previously saved data intact', () => {
  const previous = JSON.stringify([record('prior')]); const store = storage(previous);
  store.setItem = () => { throw new Error('quota'); };
  assert.throws(() => appendReview(store, record('new')), /용량/);
  assert.equal(store.raw, previous);
});

test('JSON export contains all browser reviews without deleting or changing storage', () => {
  const store = storage(JSON.stringify([record()])), raw = store.raw;
  const exported = JSON.parse(exportReviews(store, { now }));
  assert.equal(exported.storage, 'browser-local'); assert.equal(exported.exportedAt, now.toISOString());
  assert.deepEqual(exported.reviews, [record()]); assert.equal(store.raw, raw); assert.equal(store.writes, 0);
});

test('new reviews cannot be appended without a video or identifier', () => {
  const store = storage();
  assert.throws(() => appendReview(store, { ...record(), videoId: null }), /영상/);
  const noId = { ...record() }; delete noId.id;
  assert.throws(() => appendReview(store, noId), /영상/);
  assert.equal(store.writes, 0);
});
