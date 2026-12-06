import { expect, it } from 'vitest';
import { audioSeconds, formatAudioClock } from './audioDuration';

it.each([
  [0.4, '0:01'], // short recordings never read as 0:00
  [1, '0:01'],
  [1.0004, '0:01'], // container float noise does not add a second
  [1.2, '0:02'], // fractional seconds round up, matching the encoded-media duration
  [59.6, '1:00'], // minute boundary
  [60, '1:00'],
  [60.0005, '1:00'],
  [61.01, '1:02'],
  [125, '2:05'],
])('formats %s s as %s', (seconds, label) => expect(formatAudioClock(seconds)).toBe(label));

it.each([Number.NaN, Number.POSITIVE_INFINITY, -1, 0])('treats missing or invalid metadata %s as 0:00', seconds => {
  expect(audioSeconds(seconds)).toBe(0);
  expect(formatAudioClock(seconds)).toBe('0:00');
});
