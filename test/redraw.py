"""Fictional profiles in independent browsers for a full redraw cycle."""
from pathlib import Path
import os, json
from tempfile import TemporaryDirectory
from secrets import token_urlsafe
from playwright.sync_api import sync_playwright,expect
from walk import click,trial,capture

def run(browser,clock,tag):
    clock.write_text('2026-12-25T10:00:00-05:00')
    with trial(calendar=clock) as base:
        names=['Fir','Mint','Snow','Ice','Oak','Leaf']
        def phone():
            p=browser.new_page(viewport={'width':375,'height':812},is_mobile=True,has_touch=True)
            p.set_default_timeout(4500)
            p.on('dialog',lambda d:d.accept())
            return p
        def post(p,action,**data):
            r=p.request.post(base+'/api/'+action,headers={'Origin':base},data=data)
            assert r.ok,(action,r.status)
            return r.json()
        def view(p):return p.request.get(base+'/api/view').json()
        pages={n:phone() for n in names}
        owner,departing,member,admin,helper,quiet=pages.values()
        prompts=[]
        for person in (owner,admin):
            person.on('dialog',lambda d:prompts.append(d.message))
        post(owner,'setup',name='Fir',email='fir@example.org',**{'pass':token_urlsafe(18)})
        rows='Name,Email,2026 name\n'+'\n'.join(n+','+n.lower()+'@example.org,'+('Snow' if n=='Fir' else '') for n in names)
        plan=post(owner,'previewList',text=rows,year=2026)
        post(owner,'loadList',text=rows,year=2026,version=plan['version'])
        for n in names[1:]:
            post(pages[n],'join',email=n.lower()+'@example.org',**{'pass':token_urlsafe(18)})
        clock.write_text('2027-08-01T12:00:00-04:00')
        ids={x['name']:x['id'] for x in view(owner)['family']}
        post(owner,'setAdmin',year=2027,person=ids['Ice'],enabled=True,version=view(owner)['rosterVersion'])
        # A ring in which everybody can get their first choice. After Mint
        # withdraws Fir can't draw Snow again. Oak's consent frees Leaf.
        for i,n in enumerate(names):
            post(pages[n],'participate',year=2027,active=True)
            choices=[ids[names[(i+1)%6]]]
            if i==0:choices.extend([ids['Leaf'],ids['Oak']])
            post(pages[n],'choose',year=2027,want=choices,avoid=[],ranked=True)
        clock.write_text('2027-10-14T12:00:00-04:00')
        assert post(owner,'reveal',year=2027)['name']=='Mint'
        owner.clock.install()
        owner.goto(base)
        click(owner,'See my draw')
        expect(owner.locator('.answer h1')).to_have_text('Mint')
        departing.goto(base)
        click(departing,'Withdraw')
        expect(departing.locator('aside')).to_contain_text('out')
        owner.clock.fast_forward(61000)
        expect(owner.locator('.answer')).to_have_count(0)
        expect(owner.locator('.redraw-card.urgent')).to_contain_text('Your recipient withdrew')
        expect(owner.locator('[data-redraw]')).to_have_count(0)
        if tag=='full':
            # Two independent admins must explicitly agree. A Yes in the poll isn't a vote.
            def panel(p):
                click(p,'Admin')
                if not p.locator('[data-vote]').is_visible():
                    p.locator('details').filter(has=p.locator('[data-vote]')).locator('summary').first.click()
            admin.goto(base)
            # Both pages initially have zero approvals. Even an outdated page must warn.
            panel(owner)
            panel(admin)
            prompts.clear()
            admin.locator('[data-vote=yes]').click()
            expect(admin.locator('.redraw-status')).to_contain_text('1 of 2')
            assert view(owner)['phase']=='locked'
            capture(admin,'redraw-vote',full=True)
            # The other admin sees the same proposal from a different page.
            owner.reload()
            click(owner,'Family')
            expect(owner.locator('header nav .badge')).to_be_visible()
            owner.locator('[data-ballot=full]').tap()
            expect(owner.locator('.vote-sheet')).to_contain_text('1 of 2')
            capture(owner,'full-vote-dialog')
            owner.locator('.vote-sheet [data-vote=yes]').tap()
            expect(owner.locator('dialog.vote-sheet')).to_have_count(0)
            click(owner,'Admin')
            expect(owner.locator('.redraw-status.done')).to_be_visible()
            assert len(prompts)==2 and all('immediately' in warning for warning in prompts),prompts
            assert view(owner)['redraw']['kind']=='full'
            for i,n in enumerate(names):
                if n!='Mint':
                    assert post(pages[n],'reveal',year=2027)['name']!=names[(i+1)%6]
            capture(owner,'redraw-full',full=True)
            for p in pages.values():p.close()
            print('PASS full redraw requires all current admins and changes every name',flush=True)
            return
        capture(owner,'redraw-required-'+tag,full=True)
        for p in (member,admin,helper,quiet):p.goto(base)
        expect(member.locator('.redraw-card')).to_contain_text('Open to drawing a different name?')
        expect(member.locator('[data-redraw]')).to_have_text(['Yes','No'])
        expect(member.locator('[data-redraw][aria-pressed=true]')).to_have_count(0)
        capture(member,'redraw-question-'+tag,full=True)
        member.set_viewport_size({'width':320,'height':720})
        member.locator('[data-tip=different]').tap()
        tip=member.locator('[role=tooltip]:visible')
        expect(tip).to_be_visible()
        assert tip.evaluate('''el=>{
            const range=document.createRange()
            range.selectNodeContents(el)
            return range.getClientRects().length<=2
        }'''),tip.inner_text()
        member.keyboard.press('Escape')
        member.set_viewport_size({'width':375,'height':812})
        click(member,'Family')
        expect(member.locator('.redraw-card')).to_be_visible()
        click(member,'No')
        expect(member.locator('[data-redraw=no]')).to_have_attribute('aria-pressed','true')
        click(admin,'Admin')
        expect(admin.locator('.redraw-status')).to_be_visible()
        expect(admin.locator('.redraw-left')).to_contain_text('48')
        expect(admin.locator('.redraw-waiting')).to_have_count(0)
        capture(admin,'redraw-admin-'+tag,full=True)
        admin.locator('[data-tip=redraw]').tap()
        expect(admin.locator('[role=tooltip]:visible')).to_contain_text('48')
        assert admin.locator('[role=tooltip]:visible').evaluate("e=>getComputedStyle(e).position!=='fixed'")
        capture(admin,'redraw-steps-'+tag)
        admin.keyboard.press('Escape')
        if tag=='mobile':
            click(admin,'My draw')
            click(admin,'Yes')
            expect(admin.locator('[data-redraw=yes]')).to_have_attribute('aria-pressed','true')
            assert view(admin)['redraw']['admin']['valid']
            assert view(admin)['phase']=='locked'
        else:
            clock.write_text('2027-10-16T12:00:00-04:00')
            owner.reload()
            click(owner,'Admin')
            expect(owner.locator('.redraw-waiting')).to_contain_text('Oak')
            expect(owner.locator('.redraw-waiting')).not_to_contain_text('Snow')
            capture(owner,'redraw-overdue',full=True)
            admin.reload()
            click(admin,'Admin')
            expect(admin.locator('.redraw-waiting')).to_have_count(0)
            assert 'waitingNames' not in view(admin)['redraw']['admin']
            helper.reload()
        click(helper,'Yes')
        expect(helper.locator('.redraw-card')).to_contain_text('Your draw changed')
        expect(helper.locator('[data-redraw]')).to_have_count(0)
        capture(helper,'redraw-changed-'+tag,full=True)
        for p in [admin,quiet,member]:
            p.reload()
            expect(p.locator('header nav [data-page=home]')).to_have_text('My draw')
            expect(p.locator('[data-redraw],.redraw-card.changed')).to_have_count(0)
        click(admin,'Admin')
        expect(admin.locator('.redraw-status.done')).to_be_visible()
        expect(admin.locator('.redraw-waiting')).to_have_count(0)
        capture(admin,'redraw-complete-'+tag,full=True)
        admin.locator('.redraw-status [data-share]').click()
        announcement=admin.locator('dialog textarea')
        expect(announcement).to_be_visible()
        text=announcement.input_value()
        config=Path(os.environ.get('SANTA_SETTINGS','examples/test.json'))
        expected_url=json.loads(config.read_text())['publicUrl']
        assert expected_url and expected_url in text and 'Yes' in text
        assert not any(n in text for n in names)
        capture(admin,'redraw-facebook-'+tag)
        click(admin,'Done')
        click(helper,'See my draw')
        expect(helper.locator('.answer h1')).to_have_text('Snow')
        helper.get_by_text('Swapped your draw?',exact=True).click()
        actual=helper.locator('.actual-pick select')
        actual.select_option(label='Leaf')
        expect(helper.locator('.history-status')).to_be_empty()
        expect(helper.locator('.answer h1')).to_have_text('Snow')
        capture(helper,'actual-gift-'+tag,full=True)
        click(helper,'Hide my draw')
        expect(helper.locator('.actual-pick,.answer')).to_have_count(0)
        assert '2027' not in view(helper)['past']
        clock.write_text('2027-12-26T00:01:00-05:00')
        helper.reload()
        click(helper,'History')
        expect(helper.locator('select[name=y2027]')).to_have_value(ids['Leaf'])
        capture(helper,'actual-history-'+tag,full=True)
        helper.locator('[data-original]:visible').first.click()
        expect(helper.locator('.history-status')).to_be_empty()
        assert view(helper)['past']['2027']['id']==ids['Snow']
        for p in pages.values():p.close()
        print('PASS private invitations, timer, settlement, announcement and actual history',tag,flush=True)

if __name__=='__main__':
    with TemporaryDirectory() as folder,sync_playwright() as pw:
        for engine,tag in [(pw.chromium,'mobile'),(pw.webkit,'webkit'),(pw.chromium,'full')]:
            b=engine.launch()
            run(b,Path(folder)/'clock',tag)
            b.close()
