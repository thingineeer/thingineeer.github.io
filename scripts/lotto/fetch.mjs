// 동행복권 공개 자료에서 새 회차를 받아 lotto/data/latest.json 을 만든다(앱인토스 '로또 당첨' 앱이 읽는다).
// 앱 번들이 이미 아는 회차(BASE 까지)는 넣지 않는다. 최근 4회차는 당첨금·판매점이 늦게 채워질 수 있어 매번 다시 받는다.
// 모양: { updatedAt, draws: [[회차, 번호 6, 보너스, 1~5등 (당첨자 수, 한 명 당첨금) × 5]], wins: [[회차, 판매점 id, 이름, 주소, 위도, 경도, 0 자동|1 수동|2 반자동]] } (온라인은 id 0)
// 사용: node scripts/lotto/fetch.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const BASE = { draw: 1249, wins: 1241 };
const FILE = new URL('../../lotto/data/latest.json', import.meta.url);
const HOST = 'https://www.dhlottery.co.kr';
const ONLINE = '51100000';

/** 추첨이 끝난 가장 최근 회차(토요일 20:35 한국 시간) */
export const lastDrawn = (now) => Math.floor((now - Date.UTC(2002, 11, 7, 11, 35)) / (7 * 864e5)) + 1;

export function toDrawRow(d) {
  const nums = [1, 2, 3, 4, 5, 6].map((i) => Number(d['tm' + i + 'WnNo'])).sort((a, b) => a - b);
  const row = [Number(d.ltEpsd), ...nums, Number(d.bnsWnNo), ...[1, 2, 3, 4, 5].flatMap((r) => [Number(d['rnk' + r + 'WnNope'] ?? 0), Number(d['rnk' + r + 'WnAmt'] ?? 0)])];
  const balls = row.slice(1, 8);
  if (!row.every(Number.isFinite) || new Set(balls).size !== 7 || balls.some((n) => n < 1 || n > 45)) throw new Error('회차 자료 모양이 다르다: ' + JSON.stringify(d).slice(0, 300));
  return row;
}
export function toWinRow(n, w) {
  const method = { Q: 0, M: 1, B: 2 }[w.atmtPsvYn];
  if (method === undefined) throw new Error('판매점 자료 모양이 다르다: ' + JSON.stringify(w).slice(0, 300));
  if (String(w.ltShpId) === ONLINE) return [n, 0, '', '', 0, 0, method];
  return [n, Number(w.ltShpId), w.shpNm.trim(), (w.rdnm ?? '').trim().replace(/\s+/g, ' '), Number(w.shpLat), Number(w.shpLot), method];
}

async function get(path, referer) {
  const r = await fetch(HOST + path, {
    headers: { accept: 'application/json', 'x-requested-with': 'XMLHttpRequest', referer: HOST + referer, 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' },
    signal: AbortSignal.timeout(20_000),
  });
  const text = await r.text();
  if (!r.ok || !text.trimStart().startsWith('{')) throw new Error('응답이 자료가 아니다(점검 시간일 수 있다) ' + r.status + ' ' + path);
  return JSON.parse(text).data?.list ?? [];
}

async function main() {
  const old = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { draws: [], wins: [] };
  const last = lastDrawn(Date.now());
  const draws = new Map(old.draws.map((d) => [d[0], d]));
  const wins = new Map();
  for (const w of old.wins) wins.set(w[0], [...(wins.get(w[0]) ?? []), w]);

  for (let n = Math.min(BASE.draw, BASE.wins) + 1; n <= last; n++) {
    const fresh = n > last - 4;
    if (n > BASE.draw && (fresh || !draws.has(n))) {
      const d = (await get('/lt645/selectPstLt645InfoNew.do?srchDir=center&srchLtEpsd=' + n, '/lt645/result')).find((x) => Number(x.ltEpsd) === n);
      if (d) draws.set(n, toDrawRow(d));
      else console.log(n + '회 번호가 아직 없다');
    }
    if (n > BASE.wins && (fresh || !wins.has(n))) {
      const list = await get('/wnprchsplcsrch/selectLtWnShp.do?srchWnShpRnk=1&srchLtEpsd=' + n + '&srchShpLctn=', '/wnprchsplcsrch/home');
      if (list.length) wins.set(n, list.map((w) => toWinRow(n, w)));
      else console.log(n + '회 1등 판매점이 아직 없다');
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  const rows = (m) => [...m].sort((a, b) => a[0] - b[0]);
  const next = { draws: rows(draws).map(([, d]) => d), wins: rows(wins).flatMap(([, w]) => w) };
  if (JSON.stringify(next) === JSON.stringify({ draws: old.draws, wins: old.wins })) return console.log('바뀐 것이 없다');
  mkdirSync(new URL('.', FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify({ updatedAt: new Date().toISOString(), ...next }) + '\n');
  console.log('저장: 번호 ' + next.draws.length + '회차, 1등 ' + next.wins.length + '건, 마지막 ' + (next.draws.at(-1)?.[0] ?? '-') + '회');
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
