"""Local CI. A failed suite leaves any running installation untouched."""
import os, sys, subprocess
from pathlib import Path
root=Path(__file__).resolve().parents[1]
env=dict(os.environ)
for k in ('SANTA_DATA','SANTA_SETTINGS','SANTA_BACKUPS','SANTA_CONTAINER','SANTA_SHARED','SANTA_PROJECT'):
    env.pop(k,None)
env.setdefault('PREVIEW_DIR',str(root/'artifacts'))
Path(env['PREVIEW_DIR']).mkdir(parents=True,exist_ok=True)
def run(*args):
    subprocess.run(args,cwd=root,env=env,check=True)
run('npm','run','check')
run('npm','test')
run('node','examples/engine.mjs')
run(sys.executable,'test/browsers.py')
env['SANTA_SETTINGS']=str(root/'examples/test.json')
for test in ['votes','attendance','redraw']:
    run(sys.executable,'test/'+test+'.py')
env.pop('SANTA_SETTINGS')
run('npm','run','build')
print('All local gates passed. Review the rendered images before any deployment.')
