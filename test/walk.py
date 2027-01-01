"""Run against a disposable in-memory instance only. No real credentials."""
import os
import re
from urllib.parse import unquote
from pathlib import Path
from secrets import token_urlsafe
from subprocess import Popen, PIPE

from playwright.sync_api import sync_playwright, expect
from contextlib import contextmanager

@contextmanager
def trial(calendar=False):
    js = 'import {listen} from "./server.mjs"; const app=await listen(0,":memory:");console.log(app.address().port)'
    if calendar:
        import json
        js='import {readFileSync} from "node:fs"; '+js.replace('listen(0,":memory:")','listen(0,":memory:",()=>Date.parse(readFileSync('+json.dumps(str(calendar))+',"utf8")))' )
    process = Popen(['node','--input-type=module','-e',js], stdout=PIPE, text=True)
    try:
        yield "http://127.0.0.1:"+process.stdout.readline().strip()
    finally:
        process.terminate()
        process.wait(timeout=8)

def click(page,name):
    if name in ('Admin','History','Family','My draw','Register'):
        target={'Admin':'manage','History':'mine','Family':'family','My draw':'home','Register':'home'}[name]
        page.locator('header nav [data-page='+target+']').click()
    elif name=='See my draw':
        page.locator('main button[data-act=reveal]:not(.parcel)').click()
    else:
        page.get_by_role("button", name=name, exact=True).click()

def help_sheet(page):
    page.locator('footer button').click()
    dialog=page.get_by_role('dialog')
    expect(dialog).to_be_visible()
    return dialog

def in_app_feedback(page):
    dialog=help_sheet(page)
    dialog.locator('summary').click()
    expect(dialog.locator('[name=message]')).to_be_visible()
    expect(dialog.locator('[name=kind] option')).to_have_text(['Suggestion','Problem'])
    capture(page,'feedback-form')

def capture(page, name, *, full=False):
    # A full-page image should show the header at the top of the document.
    # Separate scrolled captures exercise the sticky controls at viewport size.
    if full:page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
    page.evaluate("document.fonts.ready")
    page.evaluate("Promise.all(Array.from(document.images, img => img.decode()))")
    assert page.evaluate("""Array.from(document.images).every(img =>
        img.naturalWidth && img.clientWidth > 0 && img.clientHeight > 0)"""), name
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), name
    assert page.locator('main').inner_text().strip(), name
    if page.locator('aside').is_visible():
        assert page.evaluate("""()=>{
            const note=document.querySelector('aside'),rect=note.getBoundingClientRect()
            if(rect.bottom<=0)return true
            const edge=document.querySelector('header').getBoundingClientRect().bottom
            return rect.top>=edge-1 && rect.bottom<=innerHeight &&
                (scrollY>1||rect.bottom<=document.querySelector('main').getBoundingClientRect().top+1)
        }"""),name
    if folder := os.getenv('PREVIEW_DIR'):
        page.screenshot(path=Path(folder)/(name+'.png'), full_page=full, animations='disabled')

def check_email(page):
    expect(page.locator('input[type=password]')).to_have_count(1)
    email = page.get_by_label('Email address',exact=True)
    expect(email).to_have_attribute('type','email')
    expect(email).to_have_attribute('inputmode','email')
    expect(email).to_have_attribute('autocomplete','username')
    assert email.evaluate('field => field.required')
    email.fill('not-an-email')
    assert not email.evaluate('field => field.checkValidity()')
    email.clear()

def join(page, user, initial=False, review=False):
    click(page, 'Set up this preview' if initial else 'First visit')
    check_email(page)
    if user in ('Pine','Fern'):
        capture(page, 'setup' if initial else 'request', full=True)
    passwd=token_urlsafe(16)
    if initial: page.locator('[name=name]').fill(user)
    else: expect(page.locator('[name=name]')).to_have_count(0)
    for key,value in [('email',user.lower()+'@example.org'),('pass',passwd)]:
        page.locator(f'input[name="{key}"]').fill(value)
    page.locator('form button').click()
    if not initial and not review and user not in ('Outside',):
        page.locator('main .history-intro, main .scene, main .register').first.wait_for()
        if page.get_by_role('button',name='Continue').count(): click(page,'Continue')
    return passwd

def main():
    with trial() as url, sync_playwright() as p:
        browser=p.chromium.launch()
        desktop=browser.new_page(viewport={"width":1150,"height":780})
        mobile=browser.new_page(viewport={"width":390,"height":844},is_mobile=True, has_touch=True)
        for page in [desktop,mobile]:
            page.set_default_timeout(4000)
        desktop.goto(url)
        expect(desktop.get_by_text('Set up this preview')).to_be_visible()
        capture(desktop, 'landing')
        join(desktop,'Pine',True)
        expect(desktop.get_by_text('Hello, Pine.')).to_be_visible()
        mobile.goto(url)
        expect(mobile.get_by_role('button',name='First visit')).to_be_visible()
        assert 'Pine' not in mobile.locator('body').inner_text()
        capture(mobile, 'mobile')
        click(mobile,'How it works')
        expect(mobile.locator('.quick-guide')).to_contain_text('1-hour countdown')
        expect(mobile.locator('.quick-guide')).to_contain_text('come back to the app')
        expect(mobile.locator('.quick-guide')).to_contain_text('“I’m out”')
        expect(mobile.locator('.quick-guide')).not_to_contain_text('admin')
        expect(mobile.locator('.draw-details')).to_be_hidden()
        capture(mobile,'rules-basic',full=True)
        mobile.get_by_role('tab',name='Draw rules',exact=True).click()
        rules=mobile.locator('.draw-details')
        expect(rules).to_contain_text('When does the draw take place?')
        expect(rules).not_to_contain_text('What if a reply is late?')
        expect(rules).to_contain_text('tap “See my draw”, then “Swapped your draw?”')
        expect(rules).to_contain_text('edit “History”')
        expect(rules).to_contain_text('Signed-in family can see who’s registered to participate.')
        expect(rules).not_to_contain_text('We don’t check who owns an address')
        expect(mobile.locator('.draw-details')).to_contain_text('To draw you, your partner would need to request you separately.')
        section = mobile.locator('article').filter(has=mobile.get_by_role('heading',name='Late withdrawals',exact=True))
        expect(section.locator('h2')).to_be_visible()
        expect(section).to_contain_text('48 hours')
        expect(section).to_contain_text('Withdraw')
        expect(section).to_contain_text('Nobody has to approve it.')
        expect(mobile.get_by_role('heading',name='Keeping the secret').locator('..')).not_to_contain_text('withdrawal')
        expect(mobile.locator('main')).not_to_contain_text('2027')
        expect(mobile.locator('main')).not_to_contain_text('grandparent')
        expect(mobile.locator('main')).to_contain_text('Tuesday after Thanksgiving')
        capture(mobile,'rules',full=True)
        mobile.get_by_role('tab',name='Admin rules',exact=True).click()
        expect(mobile.locator('.draw-details')).to_be_hidden()
        expect(mobile.locator('.admin-guide')).to_contain_text('Submitted by')
        capture(mobile,'rules-admin',full=True)
        click(mobile,'Family Christmas')
        join(mobile,'Outside')
        expect(mobile.get_by_text('We couldn’t set up this address.',exact=False)).to_be_visible()
        capture(mobile,'unlisted',full=True)
        click(mobile,'Family Christmas')
        click(desktop,'Admin')
        desktop.locator('summary').filter(has_text='Import from a spreadsheet').click()
        desktop.locator('#list-file').set_input_files({'name':'roster.csv','mimeType':'text/csv','buffer':b'Name,Email,Generation\nFern,fern@example.org,Second'})
        expect(desktop.locator('[name=text]')).to_have_value('Name,Email,Generation\nFern,fern@example.org,Second')
        click(desktop,'Preview list')
        expect(desktop.get_by_text('Review before saving')).to_be_visible()
        click(desktop,'Save changes')
        expect(desktop.locator('.roster tbody tr td:nth-child(2) [aria-hidden]')).to_have_count(2)
        pw=join(mobile,'Fern')
        expect(mobile.get_by_text('Hello, Fern.')).to_be_visible()
        capture(mobile,'waiting')
        sheet=help_sheet(mobile)
        drafts=[unquote(href) for href in sheet.locator('a[href^="mailto:"]').evaluate_all('links=>links.map(a=>a.href)')]
        assert len(drafts)==2 and all(link.lower().startswith('mailto:pine@example.org?') for link in drafts)
        assert any(re.search('chrome|chromium',link,re.I) for link in drafts)
        assert all('Fern' not in link and 'fern@example.org' not in link and 'http' not in link for link in drafts)
        capture(mobile,'help-sheet')
        mobile.keyboard.press('Escape')
        expect(sheet).not_to_be_visible()
        assert not mobile.get_by_role('button',name='Admin').count()
        click(mobile,'Sign out')
        click(mobile,'Sign in')
        check_email(mobile)
        capture(mobile,'login')
        mobile.get_by_label('Email address',exact=True).fill('FERN@example.org')
        mobile.locator('[name=pass]').fill(pw)
        click(mobile,'Sign in')
        expect(mobile.get_by_text('Hello, Fern.')).to_be_visible()
        assert mobile.evaluate('document.documentElement.scrollWidth<=innerWidth')
        print('PASS separate profiles, automatic first visit, narrow viewport, logout and return')
        click(desktop,'Register')
        for who in (desktop,mobile):
            click(who,'I’m in')
            expect(who.locator('[data-rsvp=yes]')).to_have_attribute('aria-pressed','true')
        desktop.reload()
        click(desktop,'Admin')
        desktop.on("dialog", lambda d: d.accept())
        click(desktop,'Close submissions')
        click(desktop,'Generate draw')
        expect(desktop.get_by_text('2027 · Ready to release')).to_be_visible()
        draft=desktop.request.get(url+'/api/view').json()['draft']
        assert draft['report']['valid'] and draft['report']['count']==2
        assert draft['withdrawals']['blocked']==2
        capture(desktop,'validation',full=True)
        mobile.reload()
        expect(mobile.get_by_text('The draw is still under',exact=False)).to_be_visible()
        click(desktop,'Release picks')
        expect(desktop.get_by_text('2027 · Names have been drawn')).to_be_visible()
        mobile.reload()
        expect(mobile.locator('input[type=password]')).to_have_count(0)
        expect(mobile.locator('header nav [data-page=home]')).to_have_text('My draw')
        expect(mobile.locator('[data-rsvp],form[data-op=choose]')).to_have_count(0)
        click(mobile,'See my draw')
        expect(mobile.get_by_role('heading',name='Pine')).to_be_visible()
        expect(mobile.locator('input[type=password]')).to_have_count(0)
        capture(mobile,'reveal')
        click(mobile,'Hide my draw')
        expect(mobile.get_by_text('Hello, Fern.')).to_be_visible()
        capture(mobile,'hidden')
        click(mobile,'Sign out')
        expect(mobile.get_by_text('First visit')).to_be_visible()
        assert 'Pine' not in mobile.locator('body').inner_text()
        expect(mobile.locator('footer button, a[href^="mailto:"]')).to_have_count(0)
        assert 'pine@example.org' not in mobile.content()
        print('PASS waiting, aggregate validation, release, reveal, hide and sign-out')
        desktop.reload()
        click(desktop,'Admin')
        expect(desktop.locator('.reply-edit .counts .in dd')).to_have_text('2')
        desktop.locator('[data-member]').filter(has_text='Fern').click()
        click(desktop,'Reset password')
        expect(desktop.locator('.profile-sheet')).to_contain_text('Password not set')
        desktop.keyboard.press('Escape')
        expect(desktop.get_by_role('dialog')).to_have_count(0)
        replacement=join(mobile,'Fern')
        click(mobile,'See my draw')
        expect(mobile.get_by_role('heading', name='Pine')).to_be_visible()
        click(mobile,'Sign out')
        click(mobile,'Sign in')
        mobile.get_by_label('Email address',exact=True).fill('fern@example.org')
        mobile.locator('[name=pass]').fill(replacement)
        click(mobile,'Sign in')
        click(mobile,'See my draw')
        expect(mobile.get_by_role('heading', name='Pine')).to_be_visible()
        print('PASS one login, same-address password replacement and unchanged pick')
        # A two-person draw cannot be repaired after one leaves. A volunteer can restore it.
        click(mobile,'Hide my draw')
        mobile.on('dialog',lambda d:d.accept())
        click(mobile,'Withdraw')
        expect(mobile.locator('[data-remote]')).to_have_count(0)
        expect(mobile.locator('aside')).to_contain_text(re.compile('out|withdraw',re.I))
        assert mobile.request.get(url+'/api/view').json()['response']=='out'
        click(mobile,'Family')
        mobile.locator('[data-share]').click()
        expect(mobile.locator('dialog textarea')).to_have_value(re.compile('.*withdraw.*',re.I|re.S))
        capture(mobile,'share-hold')
        click(mobile,'Done')
        desktop.reload()
        click(desktop,'Admin')
        expect(desktop.locator('[data-act=reveal]')).to_have_count(0)
        expect(desktop.locator('.redraw-status')).to_be_visible()
        capture(desktop,'withdrawal-hold',full=True)
        if not desktop.locator('[data-act=openRemote]').is_visible():
            desktop.locator('details').filter(has=desktop.locator('[data-act=openRemote]')).locator('summary').first.click()
        desktop.locator('[data-act=openRemote]').click()
        expect(desktop.locator('[data-act=openRemote]')).to_have_count(0)
        mobile.reload()
        expect(mobile.locator('[data-remote=yes]')).to_be_visible()
        click(mobile,'Family')
        mobile.locator('[data-share]').click()
        expect(mobile.locator('dialog textarea')).to_have_value(re.compile('.*remote.*',re.I|re.S))
        click(mobile,'Done')
        click(mobile,'My draw')
        capture(mobile,'remote-offer',full=True)
        mobile.locator('[data-remote=yes]').click()
        expect(mobile.locator('main button[data-act=reveal]:not(.parcel)')).to_be_visible()
        click(mobile,'See my draw')
        expect(mobile.get_by_role('heading',name='Pine')).to_be_visible()
        browser.close()

    with trial() as url, sync_playwright() as p:
        browser=p.chromium.launch()
        page=browser.new_page(viewport={"width":375,"height":812})
        page.set_default_timeout(4800)
        page.on("dialog", lambda d: d.accept())
        page.goto(url)
        join(page,'North',True)
        click(page,'Admin')
        expect(page.get_by_text("Build your roster")).to_be_visible()
        capture(page,'first-roster',full=True)
        # Seed a synthetic year through the test server, without putting a
        # simulation or example generator on the admin dashboard.
        expect(page.locator('[data-act=examples],form[data-op=simulate]')).to_have_count(0)
        assert page.request.post(url+'/api/examples',headers={'Origin':url},data={}).ok
        page.reload()
        click(page,'Admin')
        expect(page.locator('.reply-edit .counts .in dd')).to_have_text('19')
        expect(page.get_by_text('18 participants can’t sign in yet')).to_be_visible()
        capture(page,'organizer',full=True)
        page.get_by_text('Add participant',exact=True).click()
        new_person=page.locator('form[data-op=person]').filter(has=page.locator('input[name=id][value=""]'))
        expect(new_person.locator('[name=active],[name=optIn]')).to_have_count(0)
        page.keyboard.press('Escape')
        page.locator('[data-member]').filter(has_text='Cinnamon').click()
        editor=page.locator('form[data-op=person]').filter(has=page.locator('input[value="Cinnamon"]'))
        expect(editor.locator('[name=partner] option:checked')).to_have_text('Nutmeg')
        expect(editor.locator('[name=bans],[name=avoid]')).to_have_count(0)
        expect(editor).not_to_contain_text('Never give to')
        expect(editor.locator('[name=active],[name=optIn]')).to_have_count(0)
        expect(editor.locator('[name=generation]')).to_have_value('second')
        editor.locator('[name=preferred]').fill('Cin')
        editor.locator('[name=email]').fill('snow@example.org')
        editor.locator('[name=name]').evaluate('el=>el.closest("label").scrollIntoView()')
        capture(page,'partner-editor')
        page.get_by_role('dialog').get_by_role('button',name=re.compile('^Close')).click()
        expect(page.locator('.roster tbody tr td:nth-child(2) [aria-hidden]')).to_have_count(2)
        optional=browser.new_page(viewport={'width':360,'height':740},is_mobile=True,has_touch=True)
        optional.set_default_timeout(4500)
        optional.goto(url)
        join(optional,'Snow')
        expect(optional.get_by_text('Hello, Cin.')).to_be_visible()
        click(optional,'Register')
        expect(optional.get_by_role('button',name='I’m in',exact=True)).to_be_visible()
        capture(optional,'opt-in',full=True)
        click(optional,'I’m in')
        expect(optional.locator('[data-rsvp=yes]')).to_have_attribute('aria-pressed','true')
        expect(optional.locator('form[data-op=choose]')).to_be_visible()
        expect(optional.locator('main')).not_to_contain_text('Flurry')
        capture(optional,'empty-preferences',full=True)
        click(optional,'Choose preferred names')
        picker=optional.get_by_role('dialog')
        expect(picker.get_by_role('checkbox')).to_have_count(20)
        capture(optional,'large-picker')
        picker.get_by_role('checkbox').last.check()
        expect(picker.get_by_role('button',name='Done')).to_be_in_viewport()
        click(optional,'Cancel')
        expect(optional.locator('[data-remove]')).to_have_count(0)
        click(optional,'I’m out')
        expect(optional.locator('[data-rsvp=no]')).to_have_attribute('aria-pressed','true')
        expect(optional.locator('form[data-op=choose]')).to_have_count(0)
        page.locator('summary').filter(has_text='Import from a spreadsheet').click()
        page.locator('[name=text]').fill('Name\tEmail\nFlurry\tdove@example.org\nAcorn\tlark@example.org')
        click(page,'Preview list')
        expect(page.get_by_text('Review before saving')).to_be_visible()
        capture(page,'email-list',full=True)
        click(page,'Save changes')
        expect(page.locator('.roster tbody tr td:nth-child(2) [aria-hidden]')).to_have_count(4)
        expect(page.get_by_text('16 participants can’t sign in yet')).to_be_visible()
        second=browser.new_page()
        third=browser.new_page()
        for user,label,who in [('Dove','Flurry',second),('Lark','Acorn',third)]:
            who.set_default_timeout(5000)
            who.goto(url)
            join(who,user)
            expect(who.get_by_text('Hello, '+label+'.')).to_be_visible()
            expect(who.get_by_role('navigation').get_by_role('button',name='History')).to_be_visible()
        expect(page.locator('main')).not_to_contain_text('Draw simulations')
        expect(page.locator('main')).not_to_contain_text('Check past records')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        click(page,'Register')
        click(page,'Choose preferred names')
        page.get_by_role('dialog').get_by_role('checkbox',name='Acorn').check()
        click(page,'Done')
        page.wait_for_function("async()=> (await (await fetch('./api/view')).json()).mine.want.length===1",polling=120)
        expect(page.get_by_role('button',name='Save preferences')).to_have_count(0)
        expect(page.get_by_role('button',name='Remove Acorn')).to_be_visible()
        capture(page,'preferences',full=True)
        click(page,'History')
        in_app_feedback(page)
        page.locator('[name=message]').fill('Add more snow')
        click(page,'Submit feedback')
        click(page,'Admin')
        page.get_by_text('Feedback · 1 new').click()
        expect(page.get_by_text('Add more snow')).to_be_visible()
        capture(page,'feedback',full=True)
        page.locator('select[name=status]').select_option('Resolved')
        click(page,'Update status')
        expect(page.locator('summary').filter(has_text=re.compile('^Feedback$'))).to_be_visible()
        click(page,'Close submissions')
        click(page,'Generate draw')
        expect(page.get_by_text('2027 · Ready to release')).to_be_visible()
        draft=page.request.get(url+'/api/view').json()['draft']
        assert draft['report']['valid'] and draft['report']['count']==19
        assert draft['withdrawals']['checked']==19 and not draft['withdrawals']['blocked']
        capture(page,'automatic-check',full=True)
        click(page,'Release picks')
        expect(page.get_by_text('2027 · Names have been drawn')).to_be_visible()
        recipients=[]
        for who in [second,third]:
            who.reload()
            click(who,'See my draw')
            recipients.append(who.locator('.answer h1').inner_text())
            assert not who.get_by_role('button',name='Admin').count()
        assert recipients[0]!=recipients[1]
        for who,other in [(second,1),(third,0)]:
            assert recipients[other] not in who.locator('.answer').inner_text()
        print('PASS independent non-organizer reveals on the same URL')
        expect(page.locator('select[name=out]')).to_have_count(0)
        # Losing one half of a required pair leaves their spouse needing a new pick.
        # Acorn can volunteer regardless of the random assignments of the other 13.
        page.locator('[data-member]').filter(has_text='Twinkle').click()
        expect(page.get_by_role('button',name='Confirm withdrawal')).to_have_count(0)
        capture(page,'repair')
        page.locator('.profile-sheet').get_by_role('button',name=re.compile('withdraw',re.I)).click()
        expect(page.locator('.redraw-status')).to_be_visible()
        redraw=third.request.get(url+'/api/view').json()['redraw']
        assert redraw['status']=='pending' and redraw['invited']
        assert third.request.post(url+'/api/redrawReply',headers={'Origin':url},
            data={'year':2027,'redrawId':redraw['id'],'reply':'yes'}).ok
        page.reload()
        click(page,'Admin')
        expect(page.get_by_text('2027 · Names have been drawn')).to_be_visible()
        assert page.request.get(url+'/api/view').json()['release']['count']==18
        click(page,'Open 2028')
        expect(page.locator('.reply-edit .counts .in dd')).to_have_text('0')
        print('PASS mobile group of 19, preferences, feedback, repair and rollover')
        browser.close()

if __name__=='__main__':
    main()
