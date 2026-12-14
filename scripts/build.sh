set -eu
mkdir -p dist/server
python3 scripts/scb.py > /dev/null
python3 - <<'PY' > dist/server/index.js
import json
from pathlib import Path
for name, path in [('STYLE','worker/style.css'),('CLIENT','worker/client.js')]:
    print('const '+name+' = '+json.dumps(Path(path).read_text(),ensure_ascii=False)+';')
print(Path('worker/riksdagen.js').read_text())
for module in ['graphics','catalog','views']:
    print(Path('worker/'+module+'.js').read_text())
print(Path('worker/index.js').read_text())
PY
