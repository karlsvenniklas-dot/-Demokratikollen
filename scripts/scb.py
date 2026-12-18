import csv
import json
import re
import sys
import unicodedata
from pathlib import Path

def read(name):
    with open(f'data/scb_{name}.csv', encoding='utf-8-sig', newline='') as handle:
        return list(csv.DictReader(handle))

def slug(name):
    normal_name = unicodedata.normalize('NFC', name).lower()
    return re.sub(r'[^a-zåäö0-9]+','-',normal_name).strip('-')

regions = read('regioner')
municipalities = read('kommuner')
halland = next(row['scb_lanskod'] for row in regions if row['scb_namn'] == 'Hallands län')
areas = [[row['scb_lanskod'], 'REGION', row['scb_namn'], 'halland' if row['scb_lanskod'] == halland else slug(row['scb_namn']), None, int(row['scb_lanskod'] == halland)] for row in regions]
areas += [[row['scb_kommunkod'], 'KOMMUN', row['namn'], slug(row['namn']), row['scb_lanskod'], int(row['scb_lanskod'] == halland)] for row in municipalities]
assert len(regions) == 21 and len(municipalities) == 290
assert len({area[0] for area in areas}) == len(areas)
assert len({(area[1],area[3]) for area in areas}) == len(areas)
assert all(re.fullmatch(r'\d{2}' if area[1]=='REGION' else r'\d{4}', area[0]) for area in areas)
assert all(area[4] in {row['scb_lanskod'] for row in regions} for area in areas if area[1]=='KOMMUN')
assert sum(area[-1] for area in areas) == 7
# Skriv UTF-8 oavsett systemets teckenkodning, så att å, ä och ö inte blir fel på Windows.
sys.stdout.reconfigure(encoding='utf-8')
print('const SCB_AREAS = '+json.dumps(areas,ensure_ascii=False)+';')
