import test from 'node:test';
import assert from 'node:assert/strict';
import {
  YoutubeTranscriptDisabledError,
  YoutubeTranscriptNotAvailableError,
  YoutubeTranscriptNotAvailableLanguageError,
  YoutubeTranscriptTooManyRequestError,
  YoutubeTranscriptVideoUnavailableError,
} from 'youtube-transcript';
import { classifyTranscriptError } from '../server/media';

test('classifyTranscriptError retries without lang only for language mismatch errors', () => {
  const err = new YoutubeTranscriptNotAvailableLanguageError('ja', ['en'], 'Iu0xeEVX5r4');
  assert.deepEqual(classifyTranscriptError(err), {
    retryWithoutLang: true,
    reason: 'empty',
  });
});

test('classifyTranscriptError treats disabled transcripts as expected without redundant retry', () => {
  const err = new YoutubeTranscriptDisabledError('Iu0xeEVX5r4');
  assert.deepEqual(classifyTranscriptError(err), {
    retryWithoutLang: false,
    reason: 'disabled',
  });
});

test('classifyTranscriptError maps unavailable, empty, and rate-limited transcript errors cleanly', () => {
  assert.deepEqual(
    classifyTranscriptError(new YoutubeTranscriptVideoUnavailableError('Iu0xeEVX5r4')),
    { retryWithoutLang: false, reason: 'unavailable' }
  );
  assert.deepEqual(
    classifyTranscriptError(new YoutubeTranscriptNotAvailableError('Iu0xeEVX5r4')),
    { retryWithoutLang: false, reason: 'empty' }
  );
  assert.deepEqual(
    classifyTranscriptError(new YoutubeTranscriptTooManyRequestError()),
    { retryWithoutLang: false, reason: 'rate_limited' }
  );
});
