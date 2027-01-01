"""Exercise the same UI with two group configurations, all on loopback."""
from pathlib import Path
import tempfile, os, subprocess, sys, json
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[1]
out=Path(os.environ.get('PREVIEW_DIR','artifacts')).resolve()
out.mkdir(parents=True,exist_ok=True)
def run(app,width,tag,preset,tmp):
  clock=tmp/'time'
  clock.write_text('2030-01-21T15:00:00Z')
  config=tmp/'settings.json'
  config.write_text(json.dumps(preset))
  env={**os.environ,'SANTA_SETTINGS':str(config)}
  script="""import {listen} from './server.mjs'; import {readFileSync} from 'node:fs';
   const srv=await listen(0,':memory:',()=>Date.parse(readFileSync(process.argv[1],'utf8')),{installed:true});console.log(srv.address().port)"""
  server=subprocess.Popen(['node','--input-type=module','-e',script,str(clock)],stdout=subprocess.PIPE,text=True,cwd=root,env=env)
  try:
    base='http://127.0.0.1:'+server.stdout.readline().strip()+'/'
    p=app.new_page(viewport={'width':width,'height':780},is_mobile=width<700,has_touch=width<700)
    p.set_default_timeout(4000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(e.message[:125]))
    p.on('dialog',lambda d:d.accept())
    def use(selector):
        t=p.locator(selector)
        t.tap() if width<700 else t.click()
    def snap(key):
        assert not errors,errors
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        p.screenshot(path=out/(tag+'-'+key+'.png'),animations='disabled')
    p.goto(base)
    expect(p.locator('header .brand')).to_have_text(preset['brand'])
    use('[data-page=join]')
    p.fill('[name=name]','Rowan Pine')
    p.fill('[name=email]','rowan@example.org')
    p.fill('[name=pass]','only fictional test credentials')
    use('form[data-op=setup] button')
    expect(p.locator('header nav [data-page=manage]')).to_be_visible()
    if preset['opening']=='03-15':
        expect(p.locator('[data-rsvp]')).to_have_count(0)
        snap('before')
        clock.write_text('2030-03-15T15:30:00Z')
        p.reload()
    expect(p.locator('[data-rsvp=yes]')).to_be_visible()
    snap('register')
    use('[data-rsvp=yes]')
    expect(p.locator('.preferences')).to_be_visible()
    snap('preferences')
    use('header nav [data-page=manage]')
    use('.vote-rules summary')
    for kind in ('early','full'):
        field=p.locator('[data-vote-rule='+kind+']')
        with p.expect_response(base+'api/setVoteRule') as r:field.select_option('majority')
        assert r.value.ok
        expect(field).to_be_enabled()
        expect(field).to_have_value('majority')
    snap('voting')
    p.reload()
    use('header nav [data-page=manage]')
    use('.vote-rules summary')
    expect(p.locator('[data-vote-rule=early]')).to_have_value('majority')
    use('[data-member]')
    expect(p.locator('[name=household]')).to_have_count(int(bool(preset['households'])))
    expect(p.locator('[name=partner]')).to_have_count(int(preset['partners']))
    expect(p.locator('[name=generation]')).to_have_count(int(preset['generations']))
    snap('profile')
    use('[data-close]')
    use('[data-page=rules]')
    snap('overview')
    p.get_by_role('tab',name='Draw rules').click()
    expect(p.locator('.draw-details')).to_contain_text(preset['zoneLabel'])
    if not preset['countdown']:
        assert 'countdown' not in p.locator('.draw-details').inner_text().lower()
    snap('rules')
    p.get_by_role('tab',name='Admin rules').click()
    snap('admin-rules')
    expect(p.locator('main')).not_to_contain_text('selected people')
    use('header nav [data-page=manage]')
    use('details:has(select[name=mode]) summary')
    due="5:30 p.m. St. John's time" if not preset['countdown'] else "7 p.m. Toronto time"
    expect(p.locator('#extension-fields')).to_contain_text(due)
    p.locator('input[name=date]').fill('2030-11-20')
    snap('extend')
    with p.expect_response(base+'api/setWindow') as saved:
        use('form:has(select[name=mode]) button[type=submit],form:has(select[name=mode]) button:not([type])')
    assert saved.value.ok
    expect(p.locator('main')).to_contain_text('November 20, 2030')
    p.reload()
    expect(p.locator('main')).to_contain_text('November 20, 2030')
    expect(p.locator('main')).to_contain_text(due)
    expect(p.locator('main')).not_to_contain_text('11:59 p.m.')
    snap('extended')
    with p.expect_response(base+'api/participate') as cleared:use('[data-rsvp=pending]')
    assert cleared.value.ok
    clock.write_text('2030-11-23T23:55:00Z' if not preset['countdown'] else '2030-11-24T00:01:00Z')
    p.reload()
    use('header nav [data-page=manage]')
    use('details:has(select[name=mode]) summary')
    expect(p.locator('input[name=date]')).to_have_attribute('min','2030-11-24')
    clock.write_text('2030-12-25T15:00:00Z')
    p.reload()
    use('header nav [data-page=manage]')
    expect(p.locator('input[name=date]')).to_have_count(0)
    p.close()
    print('PASS',tag,flush=True)
  finally:
    server.terminate(); server.wait(timeout=8)

if __name__=='__main__':
  standard=json.loads((root/'examples/settings.json').read_text())
  second={**standard,'groupTab':'Group','shareChannel':'group','firstYear':2030,'opening':'03-15','brand':'Snow Club','signedBrand':'Snow Club','eventTitle':'Snow Club draw','shareTitle':'Snow Club','dayStart':'09:00','dayEnd':'18:00','dueTime':'17:30','deadline':'11-10','countdown':False,'partners':False,'generations':True,'households':'avoid','timeZone':'America/St_Johns','zoneLabel':"St. John's"}
  with sync_playwright() as pw,tempfile.TemporaryDirectory() as d:
    for engine,width,tag,conf in [(pw.chromium,390,'phone',standard),(pw.webkit,320,'narrow',second),(pw.chromium,1200,'desktop',second)]:
      with engine.launch() as b:run(b,width,tag,conf,Path(d))
