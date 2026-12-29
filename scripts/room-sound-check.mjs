#!/usr/bin/env node
// Lot 5: the sounds round the tank, rendered off line (no card, no loudspeaker, a few seconds) and measured: each
// atmosphere is heard, none clips, their loudness stays close together, the draw is the same at every rendering, and the
// room's echo dies within its half second. Development server only.
//   node scripts/room-sound-check.mjs --base=http://127.0.0.1:4188 [--wav=<folder>]
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ATMOSPHERES } from '../src/next/ui/atmosphere.ts';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4188'),
  wav = option('wav', '');
const browser = await chromium.launch({ headless: true });
let failed = 0;
const expect = (name, ok, detail) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failed++;
};
try {
  const page = await browser.newPage();
  await page.route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(`${base}/blank`);
  const seen = await page.evaluate(async ({ keep, atmospheres }) => {
    const { RoomSound, roomEcho } = await import('/src/next/ui/roomSound.ts');
    const SECONDS = 40,
      RATE = 32000;
    const render = async (beds) => {
      const context = new OfflineAudioContext(2, SECONDS * RATE, RATE),
        room = new RoomSound(context, context.destination);
      room.play(beds, false);
      room.write(SECONDS);
      return context.startRendering();
    };
    const db = (value) => Math.round(200 * Math.log10(Math.max(value, 1e-9))) / 10;
    /** Interleaved 16-bit words, in base64: a list of numbers this long would choke the page. */
    const words = async (left, right) => {
      const both = new Int16Array(2 * left.length);
      for (let i = 0; i < both.length; i++)
        both[i] = 32767 * Math.max(-1, Math.min(1, (i % 2 ? right : left)[i >> 1]));
      const reader = new FileReader();
      await new Promise((done) => {
        reader.onload = done;
        reader.readAsDataURL(new Blob([both]));
      });
      return reader.result.split(',')[1];
    };
    const rows = [];
    for (const { id, beds } of atmospheres) {
      const [once, again] = await Promise.all([render(beds), render(beds)]);
      const left = once.getChannelData(0),
        right = once.getChannelData(1),
        other = again.getChannelData(0);
      let peak = 0,
        sum = 0,
        same = true;
      const windows = [];
      for (let i = 0, power = 0; i < left.length; i++) {
        const loud = Math.max(Math.abs(left[i]), Math.abs(right[i]));
        peak = Math.max(peak, loud);
        power += 0.5 * (left[i] ** 2 + right[i] ** 2);
        same &&= Math.abs(left[i] - other[i]) < 1e-4; // the browser's threads round as they like
        if ((i + 1) % (2 * RATE)) continue;
        windows.push(Math.sqrt(power / (2 * RATE)));
        sum += power;
        power = 0;
      }
      rows.push({
        id,
        peak: db(peak),
        loud: db(Math.sqrt(sum / left.length)),
        quietest: db(Math.min(...windows.slice(1))),
        loudest: db(Math.max(...windows)),
        same,
        ...(keep
          ? { samples: await words(left, right) }
          : {}),
      });
    }
    const silent = await render([]);
    const echo = roomEcho(new OfflineAudioContext(2, 1, RATE)).getChannelData(0),
      energy = (from, to) => echo.slice(from, to).reduce((total, v) => total + v * v, 0) / (to - from);
    return {
      rows,
      silent: silent.getChannelData(0).every((v) => v === 0),
      fall: db(Math.sqrt(energy(echo.length - 800, echo.length) / energy(200, 1000))),
    };
  }, { keep: !!wav, atmospheres: ATMOSPHERES.map(({ id, beds }) => ({ id, beds })) });
  for (const row of seen.rows) {
    expect(
      row.id,
      row.peak < -6 && row.loud > -46 && row.loud < -26 && row.quietest > -60 && row.same,
      `${row.loud} dB on average, ${row.quietest} to ${row.loudest} by two seconds, peak ${row.peak}, ${row.same ? 'the same twice' : 'NOT the same twice'}`,
    );
    if (!wav) continue;
    mkdirSync(wav, { recursive: true });
    const data = Buffer.from(row.samples, 'base64'),
      head = Buffer.alloc(44);
    head.write('RIFF', 0);
    head.writeUInt32LE(36 + data.length, 4);
    head.write('WAVEfmt ', 8);
    head.writeUInt32LE(16, 16);
    head.writeUInt16LE(1, 20);
    head.writeUInt16LE(2, 22);
    head.writeUInt32LE(32000, 24);
    head.writeUInt32LE(128000, 28);
    head.writeUInt16LE(4, 32);
    head.writeUInt16LE(16, 34);
    head.write('data', 36);
    head.writeUInt32LE(data.length, 40);
    writeFileSync(path.join(wav, `${row.id}.wav`), Buffer.concat([head, data]));
  }
  const levels = seen.rows.map((row) => row.loud);
  expect('levels', Math.max(...levels) - Math.min(...levels) < 12, `${(Math.max(...levels) - Math.min(...levels)).toFixed(1)} dB between the softest and the loudest`);
  expect('quiet room', seen.silent, seen.silent ? 'silent' : 'something is heard');
  expect('echo', seen.fall < -30, `${seen.fall} dB at its end`);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
