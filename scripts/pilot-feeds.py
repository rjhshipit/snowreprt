"""Read dated provider feeds for the SNOWREPRT resort pilot."""
import concurrent.futures
import json
import math
import re
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

API = "https://api.open-meteo.com/v1/forecast"
FIELDS = ["snowfall_sum", "temperature_2m_min", "temperature_2m_max", "wind_speed_10m_max", "weather_code", "precipitation_probability_max", "wind_direction_10m_dominant"]
UNITS = dict(zip(FIELDS, ["cm", "°C", "°C", "km/h", "wmo code", "%", "°"]))
def fetch(batch):
    query = {
        "latitude": ",".join(str(x["lat"]) for x in batch),
        "longitude": ",".join(str(x["lon"]) for x in batch),
        "elevation": ",".join(str(x["elevation"]) for x in batch),
        "timezone": "auto", "forecast_days": 7,
        "daily": ",".join(FIELDS), "hourly": "freezing_level_height",
    }
    request = Request(API + "?" + urlencode(query), headers={"User-Agent": "SnowReport/1.0 weather snapshot"})
    with urlopen(request, timeout=45) as response:
        result = json.load(response)
    fetched = datetime.now(timezone.utc)
    rows = result if isinstance(result, list) else [result]
    if len(rows) != len(batch):
        raise ValueError("Response resort count mismatch")
    records = {}
    for resort, row in zip(batch, rows):
        if abs(row["latitude"]-resort["lat"]) > 1 or abs(row["longitude"]-resort["lon"]) > 1 or row["elevation"] != resort["elevation"]:
            raise ValueError("Unexpected resort location " + resort["id"])
        daily, units = row["daily"], row["daily_units"]
        days = daily["time"]
        if len(days) != 7 or days[0] != fetched.astimezone(ZoneInfo(row["timezone"])).date().isoformat():
            raise ValueError("Response does not start with resort-local today: " + resort["id"])
        for field in FIELDS:
            if len(daily[field]) != 7 or units.get(field) != UNITS[field]:
                raise ValueError("Unexpected daily field " + field + " for " + resort["id"])
        levels = defaultdict(list)
        if row["hourly_units"].get("freezing_level_height") == "m":
            for local, level in zip(row["hourly"]["time"], row["hourly"]["freezing_level_height"]):
                levels[local[:10]].append(level)
        means = []
        for date in days:
            values = levels[date]
            complete = len(values) >= 23 and all(isinstance(n, (int, float)) and math.isfinite(n) for n in values)
            means.append(round(sum(values)/len(values)) if complete else None)
        daily["freezing_level_height_mean"] = means
        units["freezing_level_height_mean"] = "m"
        records[resort["id"]] = {
            "fetchedAt": fetched.isoformat(timespec="seconds").replace("+00:00", "Z"),
            "timezone": row["timezone"], "elevation": row["elevation"],
            "latitude": resort["lat"], "longitude": resort["lon"],
            "daily_units": units, "daily": daily
        }
    return records


def get(url):
    with urlopen(Request(url,headers={'User-Agent':'SnowReport/1.0 (published ski reports)'}),timeout=19) as r:return r.read().decode('utf-8',errors='replace')
def iso(t):return t.astimezone(timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z')
def numeric(v):
    try:n=float(v)
    except (ValueError,TypeError):return None
    if 0<=n<10000:return int(n) if int(n)==n else n
    return None
def report(source,url,station,t,snow,depth,source_url=None,elev=None,surface=None):
    if (snow is None and depth is None) or t>datetime.now(timezone.utc)+timedelta(minutes=2):return None
    return {'source':source,'sourceUrl':source_url or url,'dataUrl':url,'station':station,'elevationM':elev,
        'snow24hCm':snow,'snowDepthCm':depth,'periodStart':iso(t-timedelta(days=1)) if snow is not None else None,'periodEnd':iso(t) if snow is not None else None,
        'depthTime':iso(t) if depth is not None else None,'timeBasis':'operator report updated','surface':surface}
def epic_report(op):
    key,name,host,zone,colorado=op
    url='https://'+host+'/the-mountain/mountain-conditions/'+('weather-report.aspx' if host=='www.skicb.com' else 'snow-and-weather-report.aspx')
    s=get(url)
    m=re.search(r'FR\.snowReportData\s*=\s*',s)
    if not m:raise ValueError('Missing official snow report')
    d=json.JSONDecoder().raw_decode(s[m.end():])[0]
    m=re.fullmatch(r'Updated (\w+ \d{1,2}, 20\d{2}) at (\d{1,2}:\d{2} [AP]M) ([A-Z]+)',d.get('LastUpdatedText',''))
    if not m:raise ValueError('Missing time')
    t=datetime.strptime(m[1]+' '+m[2],'%B %d, %Y %I:%M %p').replace(tzinfo=ZoneInfo(zone))
    if t.tzname()!=m[3]:
        offsets={'PST':-8,'PDT':-7,'MST':-7,'MDT':-6,'EST':-5,'EDT':-4}
        if m[3] not in offsets:raise ValueError('Unexpected time zone '+str(m[3]))
        t=t.replace(tzinfo=timezone(timedelta(hours=offsets[m[3]])))
    return report(name,url,name+' operator snow report',t,numeric((d.get('TwentyFourHourSnowfall') or {}).get('Centimeters')),numeric((d.get('BaseDepth') or {}).get('Centimeters')),surface=d.get('OverallSnowConditions') or None)
def epic_lifts(op):
    key,name,host,zone,is_co=op
    url='https://'+host+'/the-mountain/mountain-conditions/'+('lift-and-terrain-status' if host=='www.skicb.com' else 'terrain-and-lift-status.aspx')
    s=get(url)
    # Use the rendered resort overview, not row-wise status CSS or scheduled times.
    exp=r'<span class="c118__number1--v1">\s*(\d+)\s*</span>\s*<span class="c118__number2--v1">\s*/\s*(\d+)\s*</span>\s*</div>\s*<div[^>]*>\s*(lifts|trails) open\s*</div>'
    counts={k.lower():(int(a),int(b)) for a,b,k in re.findall(exp,s,re.I)}
    if set(counts)!={'trails','lifts'} or any(a>b or b<=0 for a,b in counts.values()):raise ValueError('Missing official operational counts')
    return {'name':name,'source':name,'sourceUrl':url,'checkedAt':iso(datetime.now(timezone.utc)),'timezone':zone,'liftsOpen':counts['lifts'][0],'liftsTotal':counts['lifts'][1],'trailsOpen':counts['trails'][0],'trailsTotal':counts['trails'][1]}
def mammoth():
    # Official Mammoth site links this Mountain Powder feed as its snow-report source.
    url='https://www.mtnpowder.com/feed?resortId=60';d=json.loads(get(url))
    if d.get('Name')!='Mammoth Mountain':raise ValueError('Mismatched data')
    snow=d['SnowReport'];p=snow['BaseArea'];t=datetime.fromisoformat(snow['LastUpdate'])
    return report('Mammoth Mountain',url,p['Name']+' · Mammoth Mountain',t,numeric(p.get('Last24HoursCm')),numeric(p.get('BaseCm')),'https://www.mammothmountain.com/on-the-mountain/mountain-report',surface=snow.get('BaseConditions'))
def snowbird():
    url = 'https://api.snowbird.com/api/v1/dor/agent-friendly/snow-reports'
    text = get(url)
    stamp = re.search(r'^Published Date: ([0-9 :\-]+)$', text, re.M)
    snow = re.search(r'^24 Hour Total: ([0-9.]+) inches\b', text, re.M)
    if not stamp or not snow:
        raise ValueError('Missing dated Snowbird measurement')
    at = datetime.fromisoformat(stamp[1]).replace(tzinfo=ZoneInfo('America/Denver'))
    return report('Snowbird', url, 'Snowbird operator report', at, round(float(snow[1])*2.54, 2), None,
                  'https://www.snowbird.com/the-mountain/mountain-report/current-conditions-weather/')

def incoming(points):
    keys = ('lat', 'lon', 'elevation')
    query = dict(zip(('latitude','longitude','elevation'),
                     [','.join(str(p[k]) for p in points) for k in keys]))
    query.update(hourly='snowfall', timeformat='unixtime', timezone='GMT', forecast_hours=74)
    raw = json.loads(get(API+'?'+urlencode(query)))
    if len(raw) != len(points):
        raise ValueError('Unexpected forecast count')
    start = math.ceil(datetime.now(timezone.utc).timestamp()/3600)*3600
    result = {}
    for p, row in zip(points, raw):
        if abs(row['latitude']-p['lat'])>1 or abs(row['longitude']-p['lon'])>1 or row['elevation']!=p['elevation']:
            continue
        if row['hourly_units'].get('snowfall')!='cm':
            continue
        hours = dict(zip(row['hourly']['time'], row['hourly']['snowfall']))
        values = [hours.get(start+i*3600) for i in range(1,73)]
        if all(isinstance(v,(int,float)) and math.isfinite(v) and v>=0 for v in values):
            result[p['id']] = {'start':iso(datetime.fromtimestamp(start,timezone.utc)),
                               'end':iso(datetime.fromtimestamp(start+72*3600,timezone.utc)),
                               'snow72hCm':round(sum(values),2)}
    return result

def collect(point):
    key = point['id']
    result = {}
    tasks = {'seed': lambda: fetch([point])[key]}
    epic = {
        'vail': ('Vail Mountain', 'www.vail.com', 'America/Denver'),
        'skimap-510': ('Breckenridge Ski Resort', 'www.breckenridge.com', 'America/Denver'),
        'whistler': ('Whistler Blackcomb', 'www.whistlerblackcomb.com', 'America/Vancouver'),
    }
    if key in epic:
        operator = (key, *epic[key], True)
        tasks['observation'] = lambda: epic_report(operator)
        tasks['operating'] = lambda: epic_lifts(operator)
    if key == 'osm-way-1023308078':
        tasks['observation'] = snowbird
    if key == 'mammoth':
        tasks['observation'] = mammoth
    for field, reader in tasks.items():
        try:
            result[field] = reader()
        except Exception as error:
            print(f'{key} {field}: {error}', file=sys.stderr)
    return key, result

if __name__ == '__main__':
    points = json.load(sys.stdin)
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        results = dict(pool.map(collect, points))
        extra = [('osm-way-531000583','Keystone Resort','www.keystoneresort.com'),
                 ('osm-way-530521512','Crested Butte Mountain Resort','www.skicb.com'),
                 ('skimap-497','Beaver Creek Resort','www.beavercreek.com')]
        jobs = {pool.submit(epic_lifts, (*row, 'America/Denver', True)):row[0] for row in extra}
        for job, key in jobs.items():
            try:
                results[key] = {'operating':job.result()}
            except Exception as error:
                print(f'{key} operating: {error}', file=sys.stderr)
    try:
        for key, record in incoming(points).items():
            results[key]['incoming'] = record
    except Exception as error:
        print(f'72-hour forecast: {error}', file=sys.stderr)
    json.dump(results, sys.stdout, allow_nan=False)
