import os
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import sys,ssl,base64,hashlib,subprocess,urllib.parse, tempfile
site=sys.argv[1]
uri=urllib.parse.urlparse(site)
assert uri.scheme=='https' and uri.hostname=='127.0.0.1'
out=Path(sys.argv[2] if len(sys.argv)>2 else tempfile.mkdtemp())
out.mkdir(parents=True,exist_ok=True)
cert=ssl.get_server_certificate((uri.hostname,uri.port))
pub=subprocess.check_output(['openssl','x509','-pubkey','-noout'],input=cert.encode())
der=subprocess.check_output(['openssl','pkey','-pubin','-outform','DER'],input=pub)
pin=base64.b64encode(hashlib.sha256(der).digest()).decode()
def check_layout(p):
    p.wait_for_load_state('load')
    p.evaluate("document.fonts.ready")
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    short=p.evaluate("[...document.querySelectorAll('a,button')].filter(x=>x.getBoundingClientRect().height && x.getBoundingClientRect().height<43.9).map(x=>[x.tagName,x.className,x.getBoundingClientRect().height])")
    assert not short,short
def snap(p,name):
    p.screenshot(path=str(out/(name+'.png')),animations='disabled',full_page=True)
def new_context(browser,w):
    c=browser.new_context(viewport={'width':w,'height':860},locale='zh-CN')
    c.set_default_timeout(4000)
    c.route('**/*',lambda route: route.continue_() if urllib.parse.urlparse(route.request.url).hostname in ('127.0.0.1','localhost') else route.abort())
    return c
def enter(c,w):
    page=c.new_page()
    hops=[]
    receipts=[]
    issues=[]
    def navigation(response):
        req=response.request
        if not req.is_navigation_request(): return
        path=urllib.parse.urlparse(response.url).path
        previous=hops[-1][0] if hops else None
        hops.append((path,response.status))
        if path in ('/oauth/v2/authorize','/account/callback') or previous=='/account/callback' or req.method=='POST':
            if response.header_value('x-preview-referrer-free')!='yes':
                issues.append((path,'referrer'))
        if path=='/account/callback':
            if response.header_value('referrer-policy')!='no-referrer':
                issues.append((path,'policy'))
            if "form-action 'none'" not in response.header_value('content-security-policy'):
                issues.append((path,'csp'))
        if req.method=='POST':
            if response.header_value('x-preview-native-form')!='yes':
                issues.append((path,'metadata'))
            receipts.append(path)
    page.on('response',navigation)
    page.goto(site)
    expect(page.get_by_role('link', name='Explore Stratide')).to_be_visible()
    expect(page.get_by_role('link', name='Explore Zibblu')).to_be_visible()
    # A direct visit keeps a keyboard-accessible native fallback.
    page.goto(site+'/account')
    expect(page.get_by_role('button',name='登录 openUrain')).to_be_visible()
    check_layout(page)
    snap(page,'login-'+str(w))
    if w==320:
        page.get_by_role('button',name='登录 openUrain').focus()
        page.keyboard.press('Enter')
    else:
        page.get_by_role('link',name='返回官网').click()
        entry=page.get_by_role('link',name='Log in')
        expect(entry).to_have_attribute('href','/login')
        entry.click()
    expect(page).to_have_url(site+'/')
    if w!=320:
        assert not any(h[0]=='/account' for h in hops[hops.index(('/login',200)):])
    toggle=page.get_by_role('button',name='账户菜单')
    toggle.click()
    page.keyboard.press('Escape')
    expect(toggle).to_have_attribute('aria-expanded','false')
    toggle.click()
    for selector in ['a .portrait-mark g', 'button .switch-mark path']:
        part = page.locator('#account-actions ' + selector).first
        expect(part).to_be_attached()
        part.locator('xpath=ancestor::*[self::a or self::button][1]').hover()
        assert part.evaluate('node=>getComputedStyle(node).transform')=='none'
    snap(page,'menu-'+str(w))
    page.get_by_role('link',name='个人主页').click()
    expect(page.get_by_role('heading',name='个人资料')).to_be_visible()
    assert sum(h[0]=='/oauth/v2/authorize' for h in hops)==1
    assert len([x for x in c.cookies() if x['name']=='__Host-urain' and x['secure'] and x['httpOnly'] and x['sameSite']=='Lax' and x['domain']=='127.0.0.1'])==1
    assert page.evaluate('document.cookie')==''
    check_layout(page)
    snap(page,'profile-'+str(w))
    assert receipts==['/account/login']
    return page,hops,receipts,issues
def check_explore(page,name,section):
    product='/products/'+name.lower()
    for path in ['/', '/products']:
        page.goto(site+path)
        explore=page.get_by_role('link',name='Explore '+name,exact=True)
        expect(explore).to_have_attribute('href',product)
        expect(page.locator('a[href$="#download"]')).to_have_count(0)
        for visit in range(2):
            explore.click()
            expect(page).to_have_url(site+product)
            check_layout(page)
            assert page.evaluate('scrollY')==0
            if visit==0:
                page.locator(section).scroll_into_view_if_needed()
                assert page.evaluate('scrollY')>0
                page.go_back()

def check_product_pages(c,w):
    page=c.new_page()
    check_explore(page,'Zibblu','#download')
    expect(page.locator('a[href$="#download"]')).to_have_count(1)
    download=page.locator('#main').get_by_role('link',name='Download',exact=True)
    expect(download).to_have_attribute('href','#download')
    download.click()
    expect(page).to_have_url(site+'/products/zibblu#download')
    release=page.locator('#download')
    expect(release.get_by_role('heading')).to_be_in_viewport()
    for platform,version in [('Windows','0.1.20'),('Linux','0.1.16'),('Android','0.1.16'),('iOS','0.1.16')]:
        row=release.get_by_role('listitem').filter(has_text=platform)
        expect(row).to_contain_text('v'+version)
        link=row.get_by_role('link').get_attribute('href')
        assert link.startswith('https://github.com/openUrain/Zibblu/releases/download/v'+version+'/Zibblu_'+version+'_')
    for suffix in ('v0.1.20/SHA256SUMS','v0.1.16/SHA256SUMS'):
        expect(release.locator('a[href$="'+suffix+'"]')).to_have_count(1)
    check_layout(page)
    check_explore(page,'Stratide','#research')
    windows=page.get_by_role('link',name='Download for Windows')
    web=page.get_by_role('link',name='Web Dashboard',exact=True)
    expect(windows).to_have_attribute('href','https://github.com/openUrain/Stratide/releases/download/v0.4.0/Stratide-Setup-0.4.0-x64.exe')
    expect(web).to_have_attribute('href','https://stratide.openurain.com/')
    left,right=windows.bounding_box(),web.bounding_box()
    assert left['y']==right['y'] and left['x']+left['width']<=right['x']
    hero=page.locator('.screen img')
    hero.evaluate('img=>img.decode()')
    assert hero.evaluate('img=>img.currentSrc').endswith('stratide-compact.png' if w<=704 else 'stratide.png')
    section=page.locator('#deployment')
    expect(section).to_contain_text('openUrain account')
    expect(section).to_contain_text('your own paper ledger')
    expect(section.locator('a[download], a[href*="releases/download"]')).to_have_count(0)
    record=page.get_by_role('radio',name='Fills')
    record.click()
    expect(record).to_be_checked()
    assert record.evaluate("n=>getComputedStyle(n.nextElementSibling).outlineStyle==='none'")
    page.keyboard.press('Tab')
    page.keyboard.press('Shift+Tab')
    expect(record).to_be_focused()
    assert record.evaluate("n=>getComputedStyle(n.nextElementSibling).outlineStyle!=='none'")
    check_layout(page)
    page.close()

with sync_playwright() as playwright:
    b=playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--ignore-certificate-errors-spki-list='+pin,'--disable-dev-shm-usage'])
    for w in [1440,390,320]:
        c=new_context(b,w)
        check_product_pages(c,w)
        p,hops,receipts,issues=enter(c,w)
        p.get_by_role('button',name='编辑').click()
        p.keyboard.press('Escape')
        p.get_by_role('button',name='编辑').click()
        field=p.locator('#name')
        field.click()
        field.fill('晨雨')
        assert field.evaluate("el=>getComputedStyle(el).outlineStyle==='none'")
        p.keyboard.press('Tab')
        p.keyboard.press('Shift+Tab')
        expect(field).to_be_focused()
        assert field.evaluate("el=>getComputedStyle(el).outlineStyle!=='none'")
        p.get_by_role('button',name='保存',exact=True).click()
        expect(p.get_by_role('heading',name='晨雨')).to_be_visible()
        p.get_by_role('button',name='编辑').click()
        p.locator('#name').fill('林澈')
        p.get_by_role('button',name='保存',exact=True).click()
        nav=p.get_by_role('navigation',name='账户设置')
        security=nav.get_by_role('link',name='账号安全',exact=True)
        expect(nav.get_by_role('link')).to_have_count(2)
        expect(nav.get_by_text('登录设备')).to_have_count(0)
        security.click()
        expect(p.get_by_role('heading',name='账号安全',exact=True)).to_be_visible()
        expect(security).to_have_attribute('aria-current','page')
        devices=p.get_by_role('link',name='登录设备')
        expect(devices).to_have_count(1)
        check_layout(p)
        snap(p,'security-'+str(w))
        devices.click()
        expect(p.get_by_role('heading',name='登录设备',exact=True)).to_be_visible()
        expect(security).to_have_attribute('aria-current','location')
        expect(nav.get_by_text('登录设备')).to_have_count(0)
        check_layout(p)
        snap(p,'sessions-'+str(w))
        security.click()
        expect(devices).to_be_visible()
        p.get_by_role('link',name='返回官网').click()
        p.get_by_role('button',name='账户菜单').click()
        p.get_by_role('link',name='个人主页').click()
        expect(p.get_by_role('heading',name='个人资料')).to_be_visible()
        assert sum(h[0]=='/oauth/v2/authorize' for h in hops)==1
        if w==320:
            p.get_by_role('button',name='更换头像').click()
            photo=Path(__file__).resolve().parents[3]/'public/brand/zibblu.png'
            p.locator('#photo-file').set_input_files(str(photo))
            expect(p.locator('#preview')).to_be_visible()
            p.get_by_role('button',name='保存头像').click()
            expect(p.get_by_text('头像已更新。')).to_be_visible()
            expect(p.locator('.portrait img.avatar')).to_be_visible()
            assert p.locator('.portrait img.avatar').evaluate('el=>el.naturalWidth')==320
            other=new_context(b,720)
            other_page,_,_,other_issues=enter(other,720)
            security.click()
            devices.click()
            p.get_by_role('button',name='退出其他设备').click()
            p.get_by_role('button',name='确认退出').click()
            other_page.reload()
            expect(other_page.get_by_role('button',name='登录 openUrain')).to_be_visible()
            assert not other_issues, other_issues
            other.close()
        if w==1440:
            p.get_by_role('button',name='退出登录').click()
            expect(p.get_by_role('button',name='登录 openUrain')).to_be_visible()
        else:
            p.get_by_role('link',name='返回官网').click()
            p.get_by_role('button',name='账户菜单').click()
            if w==320:
                expect(p.locator('.account-toggle img')).to_be_visible()
            p.get_by_role('button',name='注销').click()
            expect(p.get_by_role('link',name='Log in')).to_be_visible()
            p.reload()
            expect(p.get_by_role('link',name='Log in')).to_be_visible()
        assert not any(x['name']=='__Host-urain' for x in c.cookies())
        expected=['/account/login','/account/profile','/account/profile']
        if w==320:
            expected+=['/account/avatar','/account/revoke-others']
        assert receipts==expected+(['/account/logout'] if w==1440 else [])
        assert not issues, issues
        print(w, 'PASS: native constrained forms and no callback referrer',flush=True)
        c.close()
    b.close()
