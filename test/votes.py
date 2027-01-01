"""Two admin sessions and an ordinary member on a fictional, in-memory server."""
from pathlib import Path
from tempfile import TemporaryDirectory
from secrets import token_urlsafe
from playwright.sync_api import sync_playwright,expect
from walk import trial, click, capture


def review(browser, clock, tag, width):
    clock.write_text('2027-09-01T10:30:00-04:00')
    with trial(calendar=clock) as base:
        errors=[]
        def open_page(width):
            p=browser.new_page(viewport={'width':width,'height':720},is_mobile=width<700,has_touch=width<700)
            p.on('dialog',lambda d:d.accept())
            p.on('pageerror',lambda e:errors.append(e.message[:100]))
            p.set_default_timeout(4300)
            return p

        def post(p, op, **data):
            r=p.request.post(base+'/api/'+op,headers={'Origin':base},data=data)
            assert r.ok,(op,r.status)
            return r.json()

        def view(p):
            return p.request.get(base+'/api/view').json()

        def use(p,selector):
            target=p.locator(selector)
            if p.viewport_size['width']<700: target.tap()
            else: target.click()

        owner,admin,member=open_page(1100),open_page(width),open_page(375)
        post(owner,'setup',name='Fir',email='fir@example.org',**{'pass':token_urlsafe(16)})
        text='Name,Email\nSnow,snow@example.org\nMint,mint@example.org'
        plan=post(owner,'previewList',year=2027,text=text)
        post(owner,'loadList',text=text,year=2027,version=plan['version'])
        for p,who in ((admin,'snow'),(member,'mint')):
            post(p,'join',email=who+'@example.org',**{'pass':token_urlsafe(16)})
        post(owner,'setAdmin',year=2027,person=view(admin)['id'],version=view(owner)['rosterVersion'],enabled=True)
        for p in (owner,admin,member):post(p,'participate',year=2027,active=True)
        owner.goto(base)
        click(owner,'Admin')
        owner.get_by_text('Start or schedule a countdown',exact=True).click()
        when=owner.locator('input[name=start]')
        expect(when).to_have_value('2027-10-12T19:00')
        when.fill('2027-10-11T19:00')
        expect(owner.get_by_role('button',name='Suggest this time')).to_be_visible()
        when.fill('2027-10-12T19:00')
        expect(owner.get_by_role('button',name='Schedule start')).to_be_visible()
        use(owner,'[data-start]')
        expect(owner.locator('[data-ballot=early]')).to_be_visible()
        assert view(member)['season']['stage']=='open'
        member.goto(base)
        expect(member.locator('[data-ballot],header nav [data-page=manage]')).to_have_count(0)
        admin.goto(base)
        expect(admin.locator('header nav [data-page=manage].badge')).to_be_visible()
        click(admin,'History')
        capture(admin,'vote-prompt-'+tag)
        use(admin,'[data-ballot=early]')
        sheet=admin.locator('dialog.vote-sheet')
        expect(sheet).to_be_visible()
        details=sheet.inner_text()
        assert 'Fir' in details and '1 of 2' in details
        assert sheet.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        capture(admin,'vote-dialog-'+tag)
        use(admin,'.vote-sheet .sheet-head button')
        click(admin,'Admin')
        use(admin,'[data-ballot=early]')
        expect(sheet).to_be_visible()
        assert sheet.inner_text()==details
        use(admin,'[data-early=no]')
        expect(sheet).to_have_count(0)
        expect(admin.locator('[data-ballot]')).to_have_count(0)
        assert view(owner)['season']['stage']=='open'
        owner.reload()
        click(owner,'Admin')
        owner.get_by_text('Start or schedule a countdown',exact=True).click()
        use(owner,'[data-start]')
        expect(owner.locator('[data-ballot=early]')).to_be_visible()
        admin.reload()
        use(admin,'[data-ballot=early]')
        use(admin,'[data-early=yes]')
        expect(sheet).to_have_count(0)
        expect(admin.locator('.remaining:visible')).to_have_count(1)
        expect(admin.locator('header nav [data-page=manage].badge')).to_have_count(0)
        assert view(member)['season']['stage']=='countdown'
        assert not errors, errors
        print('PASS',tag,'early votes from History and Admin, no member access and unanimous approval')
        for p in (owner,admin,member):p.close()

if __name__=='__main__':
    with sync_playwright() as pw, TemporaryDirectory() as folder:
        for engine,tag,width in [(pw.chromium,'mobile',375),(pw.webkit,'narrow',320),(pw.chromium,'desktop',1140)]:
            with engine.launch() as browser:review(browser,Path(folder)/'clock',tag,width)
