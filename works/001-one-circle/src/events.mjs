// timeline.json から、音に使う出来事の一覧を標準出力に書く。audio/sound.py が読む
import { readFileSync } from 'node:fs';
import { events } from './scene.js';

const T = JSON.parse(readFileSync(new URL('./timeline.json', import.meta.url), 'utf8'));
console.log(JSON.stringify({ duration: T.duration, beat: T.beat, events: events(T) }));
