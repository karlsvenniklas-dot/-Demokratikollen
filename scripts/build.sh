set -eu
mkdir -p dist/server
python3 scripts/scb.py > /dev/null
# Läser och skriver UTF-8 oavsett systemets teckenkodning. Resultatet skrivs
# först till en tillfällig fil som ersätter dist/server/index.js när allt lyckats.
python3 - <<'PY'
import json, os, tempfile
from pathlib import Path
def read(path):
    return Path(path).read_text(encoding='utf-8')
parts=['const '+name+' = '+json.dumps(read(path),ensure_ascii=False)+';' for name,path in [('STYLE','worker/style.css'),('CLIENT','worker/client.js')]]
parts+=[read('worker/'+module+'.js') for module in ['riksdagen','graphics','catalog','views','index']]
target=Path('dist/server/index.js')
handle,temp=tempfile.mkstemp(dir=target.parent,prefix='.index.js.',suffix='.tmp')
try:
    with open(handle,'w',encoding='utf-8',newline='\n') as out:
        out.write(''.join(part+'\n' for part in parts))
    os.chmod(temp,0o644)
    os.replace(temp,target)
except BaseException:
    os.unlink(temp)
    raise
PY
