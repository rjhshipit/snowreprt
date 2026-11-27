// Official station observations. Snowfall and depth have independent timestamps.
// These station readings are independent of the resort model and the rankings.
const HOUR = 3600000;
const DAY = 24 * HOUR;
const swissBase = "https://data.geo.admin.ch/ch.meteoschweiz.ogd-nime";
const jmaBase = "https://www.jma.go.jp/bosai/amedas/data";
const acisBase = "https://data.rcc-acis.org/StnData";
const acisReference = "https://docs.rcc-acis.org/acisws/";
const swissReference = "https://opendatadocs.meteoswiss.ch/a-data-groundbased/a5-manual-precipitation-stations";
const japanReference = "https://www.jma.go.jp/jma/en/Activities/amedas/amedas.html";

const stations = {
  alta: { code: "USC00420072", station: "Alta town COOP", elevationM: 2655 },
  jacksonhole: { code: "USC00484910", station: "Jackson town, valley station", elevationM: 1893 },
  zermatt: { code: "zer", station: "Zermatt", elevationM: 1638 },
  andermatt: { code: "ant", station: "Andermatt", elevationM: 1435 },
  davos: { code: "dav", station: "Davos", elevationM: 1594 },
  engelberg: { code: "eng", station: "Engelberg", elevationM: 1036 },
  grindelwald: { code: "gwa", station: "Grindelwald", elevationM: 1107 },
  niseko: { code: "16217", station: "Kutchan, Niseko valley", elevationM: 176 },
  hakuba: { code: "48141", station: "Hakuba", elevationM: 703 },
  furano: { code: "12626", station: "Furano", elevationM: 174 },
  nozawa: { code: "48031", station: "Nozawa Onsen", elevationM: 576 }
};

const aliases = {
  altaskiarea: "alta", jacksonholemountainresort: "jacksonhole",
  nisekounited: "niseko", nisekograndhirafu: "niseko", nisekohirafu: "niseko",
  hakubavalley: "hakuba", hakubahappoone: "hakuba", nozawaonsen: "nozawa",
  furanoskiresort: "furano", matterhornskiparadise: "zermatt",
  zermattmatterhorn: "zermatt", davosklosters: "davos",
  andermattsedrun: "andermatt", engelbergtitlis: "engelberg", grindelwaldwengen: "grindelwald"
};

// Verified directly against the named providers on 24 November 2026.
// Swiss records are paired by their physical measurement times (see parseSwiss).
const swissSnapshotTime = "2026-11-23T06:00:00.000Z";
const japanSnapshotTime = "2026-11-24T10:00:00.000Z";
const snapshots = {
  alta: [1.016, 58.42], jacksonhole: [1.27, 5.08],
  zermatt: [0, 4], andermatt: [14, 18], davos: [4, 10],
  engelberg: [10, 10], grindelwald: [1, 1],
  niseko: [null, 2], hakuba: [0, 12], furano: [0, 0], nozawa: [0, 0]
};

const latest = new Map();
const pending = new Map();
function stationId(input) {
  const slug = String(input).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return Object.hasOwn(stations, slug) ? slug : aliases[slug] || null;
}
const usSnapshotTimes = { alta: "2026-11-24T01:00:00.000Z", jacksonhole: "2026-11-22T16:00:00.000Z" };
function isAmerican(meta) { return meta.code.startsWith("USC"); }
function isJapanese(meta) { return /^\d+$/.test(meta.code); }

function swissUrl(meta) {
  return swissBase + "/" + meta.code + "/ogd-nime_" + meta.code + "_d_recent.csv";
}
function japanUrl(meta, utc) {
  const local = new Date(utc + 9 * HOUR).toISOString();
  const day = local.slice(0, 10).replaceAll("-", "");
  const block = String(Math.floor(Number(local.slice(11, 13)) / 3) * 3).padStart(2, "0");
  return jmaBase + "/point/" + meta.code + "/" + day + "_" + block + ".json";
}
function acisUrl(meta, at) {
  const date = t => new Date(t).toISOString().slice(0, 10);
  const params = { sid: meta.code, sdate: date(at - 7 * DAY), edate: date(at),
    meta: "name,tzo,elev", elems: ["snow", "snwd"].map(name => ({ name, add: ["t", "f"] })) };
  return acisBase + "?params=" + encodeURIComponent(JSON.stringify(params));
}
function describe(id, record, mode) {
  const meta = stations[id], jp = isJapanese(meta);
  const latestTime = [record.periodEnd, record.depthTime].filter(Boolean).sort().at(-1);
  if (!latestTime) return null;
  const staleAfter = jp ? 3 * HOUR : 36 * HOUR;
  return {
    ...meta, source: jp ? "Japan Meteorological Agency" : isAmerican(meta) ? "NOAA Regional Climate Centers (ACIS)" : "MeteoSwiss",
    sourceUrl: jp ? japanReference : isAmerican(meta) ? acisReference : swissReference, ...record,
    latestTime, stale: Date.now() - Date.parse(latestTime) > staleAfter,
    snowStale: !record.periodEnd || Date.now() - Date.parse(record.periodEnd) > staleAfter,
    depthStale: !record.depthTime || Date.now() - Date.parse(record.depthTime) > staleAfter,
    mode
  };
}
function periodStart(end) {
  return end ? new Date(Date.parse(end) - DAY).toISOString() : null;
}
function snapshot(id) {
  const meta = stations[id], jp = isJapanese(meta);
  const [snow24hCm, snowDepthCm] = snapshots[id];
  const end = usSnapshotTimes[id] || (jp ? japanSnapshotTime : swissSnapshotTime);
  const periodEnd = snow24hCm === null ? null : end;
  return { snow24hCm, snowDepthCm, periodStart: periodStart(periodEnd), periodEnd,
    depthTime: end, dataUrl: jp ? japanUrl(meta, Date.parse(end)) : isAmerican(meta) ? acisUrl(meta, Date.parse(end)) : swissUrl(meta) };
}
function readSwissValue(field) {
  if (field === undefined || field.trim() === "") return null;
  const number = Number(field);
  return Number.isFinite(number) && number >= 0 ? number : null;
}
function parseSwiss(meta, text) {
  const [header, ...rows] = text.trim().split(/\r?\n/);
  const names = header.replace(/^\uFEFF/,"").split(";");
  const index = key => names.indexOf(key);
  const date = index("reference_timestamp"), station = index("station_abbr");
  const fresh = index("hns000d0"), depth = index("hto000d0");
  let snow24hCm = null, snowDepthCm = null, end = null, depthTime = null;
  // hns000d0 covers 06Z on the reference date through 06Z the following day.
  // hto000d0 is the 06Z depth on the reference date itself.
  for (const row of rows) {
    const fields = row.split(";");
    if (fields[station]?.toLowerCase() !== meta.code) continue;
    const match = /^(\d{2})\.(\d{2})\.(\d{4}) /.exec(fields[date] || "");
    if (!match) continue;
    const at = Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1]), 6);
    const observedSnow = readSwissValue(fields[fresh]);
    const observedDepth = readSwissValue(fields[depth]);
    if (observedSnow !== null && at + DAY <= Date.now() && (end === null || at + DAY > end)) {
      snow24hCm = observedSnow;
      end = at + DAY;
    }
    if (observedDepth !== null && at <= Date.now() && (depthTime === null || at > depthTime)) {
      snowDepthCm = observedDepth;
      depthTime = at;
    }
  }
  if (end === null && depthTime === null) throw Error("Missing Swiss station report");
  const periodEnd = end === null ? null : new Date(end).toISOString();
  return { snow24hCm, snowDepthCm, periodEnd, periodStart: periodStart(periodEnd),
    depthTime: depthTime === null ? null : new Date(depthTime).toISOString(), dataUrl: swissUrl(meta) };
}
async function loadAmerican(meta) {
  const dataUrl = acisUrl(meta, Date.now());
  const data = JSON.parse(await getText(dataUrl));
  const offset = data.meta?.tzo;
  if (!Number.isFinite(offset)) throw Error("Missing ACIS observation zone");
  for (const [day, snow, depth] of (data.data || []).slice().reverse()) {
    // A marks multi-day accumulations; T is a trace. Neither is a numeric daily total.
    const read = value => {
      if (!Array.isArray(value) || !/^\d+(\.\d+)?$/.test(value[0]) ||
          !Number.isInteger(value[1]) || value[1] < 0 || value[1] > 24 ||
          String(value[2]).trim() !== "") return null;
      const time = Date.parse(day + "T00:00:00Z") + (value[1] - offset) * HOUR;
      if (!Number.isFinite(time) || time > Date.now()) return null;
      return { value: Number((Number(value[0]) * 2.54).toFixed(3)), time: new Date(time).toISOString() };
    };
    const fresh = read(snow), base = read(depth);
    if (!fresh && !base) continue;
    return { snow24hCm: fresh?.value ?? null, snowDepthCm: base?.value ?? null,
      periodEnd: fresh?.time ?? null, periodStart: periodStart(fresh?.time),
      depthTime: base?.time ?? null, dataUrl };
  }
  throw Error("Missing American station report");
}
function validJma(field) {
  // Quality 0 is normal. Non-zero flags include incomplete and missing statistics.
  return Array.isArray(field) && field[1] === 0 && Number.isFinite(field[0]) && field[0] >= 0 ? field[0] : null;
}
let japanClock;
async function getText(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!response.ok) throw Error("Station feed unavailable");
  return response.text();
}
async function loadJapan(meta) {
  if (!japanClock || Date.now() - japanClock.checked > 5 * 60000) {
    japanClock = { checked: Date.now(), promise: getText(jmaBase + "/latest_time.txt").then(text => {
      const instant = Date.parse(text.trim());
      if (!Number.isFinite(instant) || instant > Date.now() + 600000) throw Error("Invalid observation time");
      return instant;
    }).catch(error => { japanClock = null; throw error; }) };
  }
  const instant = await japanClock.promise;
  const dataUrl = japanUrl(meta, instant);
  const point = JSON.parse(await getText(dataUrl));
  for (const key of Object.keys(point).sort().reverse()) {
    const m = /^(\d{4})(\d{2})(\d{2})(\d{2})0000$/.exec(key);
    if (!m) continue;
    const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9);
    if (utc > instant) continue;
    const snow24hCm = validJma(point[key].snow24h), snowDepthCm = validJma(point[key].snow);
    if (snow24hCm === null && snowDepthCm === null) continue;
    const end = new Date(utc).toISOString();
    const periodEnd = snow24hCm === null ? null : end;
    return { snow24hCm, snowDepthCm, periodEnd, periodStart: periodStart(periodEnd),
      depthTime: snowDepthCm === null ? null : end, dataUrl };
  }
  throw Error("Missing Japanese station report");
}

function storedRecord(id) {
  if (latest.has(id)) return latest.get(id);
  try {
    const item = JSON.parse(localStorage.getItem("station-report-v1-" + id));
    // Only trust records with the expected provider endpoint for this station.
    if (item?.record?.dataUrl?.startsWith(isJapanese(stations[id]) ? jmaBase + "/point/" + stations[id].code + "/" : isAmerican(stations[id]) ? acisBase + "?params=" : swissUrl(stations[id])) &&
        Number.isFinite(item.checked) && item.checked <= Date.now() &&
        [item.record.periodEnd, item.record.depthTime].some(v => Number.isFinite(Date.parse(v)))) return item;
  } catch {}
  return { checked: 0, record: snapshot(id) };
}

/** Return the last verified report immediately, or null for an unsupported resort. */
export function getSavedStationObservation(resortId) {
  const id = stationId(resortId);
  return id ? describe(id, storedRecord(id).record, "saved") : null;
}

/** Fetch official measurements. If unavailable, return the most recent saved report with its original times. */
export async function getStationObservation(resortId) {
  const id = stationId(resortId);
  if (!id) return null;
  const stored = storedRecord(id);
  if (Date.now() - stored.checked < 15 * 60000) return describe(id, stored.record, "saved");
  if (pending.has(id)) return pending.get(id);
  const meta = stations[id];
  const request = (async () => {
    try {
      const record = isJapanese(meta) ? await loadJapan(meta) : isAmerican(meta) ? await loadAmerican(meta) : parseSwiss(meta, await getText(swissUrl(meta)));
      const previous = describe(id, stored.record, "saved");
      const observation = describe(id, record, "feed");
      if (!observation || (previous && previous.latestTime > observation.latestTime)) return previous;
      const item = { checked: Date.now(), record };
      latest.set(id, item);
      try { localStorage.setItem("station-report-v1-" + id, JSON.stringify(item)); } catch {}
      return observation;
    } catch {
      return describe(id, stored.record, "saved");
    } finally {
      pending.delete(id);
    }
  })();
  pending.set(id, request);
  return request;
}
