"""Generate a compact stock batch through the authenticated admin API."""
import argparse
import getpass
import json
import uuid
from pathlib import Path
from urllib.request import Request, build_opener, HTTPRedirectHandler
import batch_issue

ORIGIN = 'https://ghost-plugin-admin.ghostproxifier.workers.dev'

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--plugin', choices=['pat-all-in-one','tunnels'], default='pat-all-in-one')
    p.add_argument('--tier', required=True, choices=['month', 'quarter', 'year'])
    p.add_argument('--count', type=int, required=True, choices=range(1, 51))
    p.add_argument('--out', required=True, type=Path)
    args = p.parse_args()
    out = args.out.resolve()
    if batch_issue.git_work_tree_of(out) or out.exists():
        p.error('Use a new private directory outside Git')
    key = getpass.getpass('Admin token: ').strip()
    out.mkdir(parents=True, mode=0o700)
    batch = str(uuid.uuid4())
    print('Batch ID',batch)
    body = dict(action='create', pluginId='com.ghostproxifier.'+args.plugin, tier=args.tier, qty=args.count, batch=batch)
    request = Request(ORIGIN+'/api', data=json.dumps(body).encode(), headers={
        'Authorization':'Bearer '+key,'Content-Type':'application/json','Origin':ORIGIN,'User-Agent':'Ghost-Stock-CLI'})
    with build_opener(NoRedirect()).open(request, timeout=60) as response:
        links = json.load(response)['links']
    with (out / (args.tier+'.txt')).open('x', encoding='ascii') as f:
        f.write('\n'.join(links)+'\n')
    print('Available cards',len(links))
