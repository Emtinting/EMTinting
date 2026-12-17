"""EM Tinting multi-page site generator.

Builds the root *.html pages (index, window-tint, paint-protection-film, colored-ppf, gallery,
about, contact, booking, ceramic-coating, paint-correction, 404 and the local SEO pages) from one
shared shell: header with dropdowns, mobile menu, footer, SEO head and structured data.

The simulator, configurator, film, PPF and booking sections are taken verbatim from the
single-page site (tools/site/legacy/index-97434b7.html) so their markup and behaviour are
unchanged; only the page around them is new.

Run from the repo root:  python3 tools/site/build.py
"""
import html
import os
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LEG = (ROOT / 'tools/site/legacy/index-97434b7.html').read_text()
SITE = 'https://emtinting.com'
V = '20261217-1'          # cache-buster for the new shell files
# Conversion tracking IDs (not secret). Leave blank to keep tracking off.
TRACK = {'ga4': '', 'ads': '', 'adsLead': '', 'adsBook': '', 'adsCall': '', 'pixel': ''}
TRACK_JSON = json.dumps(TRACK, separators=(',', ':'))
# AI assistant: URL of the Cloudflare Worker (tools/assistant-worker). Leave blank to hide the chat button.
ASSISTANT_URL = os.environ.get('EM_ASSISTANT_URL', 'https://em-tinting-ai.marianoemmanuel76.workers.dev')
ASSIST_HEAD = (f'<link rel="stylesheet" href="em-assistant.css?v={V}">\n<script>window.EM_ASSISTANT_URL={json.dumps(ASSISTANT_URL)}</script>\n'
               f'<script src="em-assistant.js?v={V}" defer></script>') if ASSISTANT_URL else ''
PHONE, PHONE_HREF, EMAIL = '346-804-9135', 'tel:+13468049135', 'emtinting@yahoo.com'
SMS = 'sms:+13468049135?body=Hi%20EM%20Tinting%2C%20I%27d%20like%20a%20quote.'
IG = 'https://www.instagram.com/em_tinting/'
GREVIEW = 'https://g.page/r/CctrPJPx2tdIEBM/review'
MAPS = 'https://www.google.com/maps/search/?api=1&query=EM+Tinting+Richmond+Texas'
CORRECTION_IMG = 'https://images.unsplash.com/photo-1603386329225-868f9b1ee6c9?auto=format&fit=crop&w=1400&q=80'
RENDER = 'media/web/colored-ppf-3d.jpg'   # real render from the 3D configurator


def img(n, w=800):
    return f'media/web/img_{n}-{w}.jpg'


# what each shop photo shows (used as alt text wherever the photo appears)
PHOTO_ALT = {
    '1549': 'Black BMW M in the EM Tinting shop during a paint protection film installation',
    '1540': 'Front-end paint protection film installation on a black BMW at EM Tinting',
    '1539': 'Black BMW M during paint protection film installation at EM Tinting',
    '8505': 'Black Ford F-150 with window tint by EM Tinting',
    '8605': 'Black Chevrolet Silverado with window tint by EM Tinting',
    '9175': 'Black Tesla Model Y after a finished install at EM Tinting',
}


def variants(src):
    """[(width, 'media/web/<name>-<w>.webp'), ...] for a local web photo, [] for anything else."""
    m = re.match(r'media/(?:web/)?(.+?)(?:-(\d+))?\.(?:jpg|jpeg|webp)$', src)
    if not m:
        return []
    out = []
    for f in (ROOT / 'media/web').glob(m.group(1).lower() + '-*.webp'):
        w = f.stem.rsplit('-', 1)[1]
        if w.isdigit():
            out.append((int(w), 'media/web/' + f.name))
    return sorted(out)


def alt_for(src):
    m = re.search(r'img_(\d+)', src)
    if m:
        return PHOTO_ALT.get(m.group(1), 'EM Tinting')
    return '3D configurator render of a vehicle in color paint protection film' if 'colored-ppf-3d' in src else 'Polished, glossy car paint after paint correction'


def pic(src, alt=None, sizes='100vw', pos='center', eager=False, w=None, h=None):
    """<img> with a WebP srcset; eager=True for the hero (LCP) image, lazy everywhere else."""
    alt = alt_for(src) if alt is None else alt
    v = variants(src)
    attrs = ''
    if v:
        attrs = f' srcset="{", ".join(f"{u} {ww}w" for ww, u in v)}" sizes="{sizes}"'
        src = next((u for ww, u in v if ww >= 800), v[-1][1])
    dims = f' width="{w}" height="{h}"' if w else ''
    load = ' fetchpriority="high"' if eager else ' loading="lazy"'
    style = f' style="object-position:{pos}"' if pos != 'center' else ''
    return f'<img src="{src}"{attrs} alt="{alt}"{dims}{load} decoding="async"{style}>'


def thumb(src):
    """320 px WebP thumbnail for the menus (falls back to the original)."""
    m = re.match(r'media/(?:web/)?(.+?)(?:-\d+)?\.(?:jpg|webp)$', src)
    return f'media/web/{m.group(1)}-thumb.webp' if m and (ROOT / f'media/web/{m.group(1)}-thumb.webp').exists() else src


HERO_SIZES = '(min-width: 900px) min(52vw, 820px), 100vw'


# ---------------------------------------------------------------------------- legacy extraction
def section(sid):
    m = re.search(r'<section id="%s"[\s\S]*?</section>' % re.escape(sid), LEG)
    assert m, sid
    return m.group(0)


def between(start, end, text=LEG):
    i = text.index(start)
    j = text.index(end, i)
    return text[i:j + len(end)]


# the inline <style> blocks of the old page that style the film / tint / PPF sections
styles = re.findall(r'<style>([\s\S]*?)</style>', between('em26-ppf-update.css', '<script>'))
legacy_css = ('/* Styles for the film, tint and PPF sections, moved out of the single-page index.html'
              ' unchanged (generated by tools/site/build.py). */\n' + '\n'.join(s.strip() for s in styles) + '\n')
(ROOT / 'em-site-legacy.css').write_text(legacy_css)

LEGACY_HEAD_TOP = between('<style id="em-retired-sections-guard">', '</script>')
LEGACY_CSS_LINKS = [m for m in re.findall(r'<link rel="stylesheet" href="([^"]+)">', LEG)]
# the configurator / simulator / preview stylesheets are added per page with fresh versions
LEGACY_CSS_LINKS = [h for h in LEGACY_CSS_LINKS if not h.startswith(('em-tint-simulator', 'em-ppf-3d', 'em-photo-preview'))]
NO_CARTOON = between('<style id="em-no-cartoon-fix">', '</script>', LEG[LEG.index('em-no-cartoon-fix') - 30:])
RETIRED = between('<style id="em-remove-retired-widgets">', '</style>')

BOOKING_SCRIPT = between("<script>\nconst form=document.getElementById('bookingForm')", '</script>')
BOOKING_SECTION = section('book')
FAQ_SECTION = between('<section class="faq section section-white">', '</section>')
FILM_SECTION = section('film')
TINT_SIM = section('tint-simulator')
PPF3D = section('ppf-3d')
PHOTO = section('photo-preview')
PPF_SHOW = section('ppf-showcase')
CERAMIC = section('ceramic-coating')
CORRECTION = section('paint-correction')

# split the old #film section: films + film details first, windshield / installation / guides later
cut = FILM_SECTION.index('<div id="windshield-tint"')
FILM_TOP = FILM_SECTION[:cut] + '</section>'
FILM_MORE = ('<section id="tint-details" class="em26-section em26-dark" aria-label="Windshield tint, installation and FAQs">'
             + FILM_SECTION[cut:])
FILM_TOP = FILM_TOP.replace('<h2>Choose Your Film</h2>', '<h2>Choose your HITEK film</h2>')


def configurator(mode, eyebrow, title, sub):
    s = PPF3D.replace('data-enabled="true"', f'data-enabled="true" data-mode="{mode}"')
    s = s.replace('data-bundle="em-ppf-3d.js?v=20261203-2"', f'data-bundle="em-ppf-3d.js?v={V}"')
    s = re.sub(r'<p class="ppf3d-eyebrow">.*?</p>', f'<p class="ppf3d-eyebrow">{eyebrow}</p>', s, count=1)
    s = re.sub(r'<h2 id="ppf3d-title">.*?</h2>', f'<h2 id="ppf3d-title">{title}</h2>', s, count=1)
    s = re.sub(r'<p class="ppf3d-sub">.*?</p>', f'<p class="ppf3d-sub">{sub}</p>', s, count=1)
    return s


def faq_items(fragment):
    out = []
    for q, a in re.findall(r'<summary>(.*?)</summary>([\s\S]*?)</details>', fragment):
        text = re.sub(r'<[^>]+>', ' ', a)
        text = html.unescape(re.sub(r'\s+', ' ', text)).replace(' →', '').strip()
        out.append({'@type': 'Question', 'name': html.unescape(q),
                    'acceptedAnswer': {'@type': 'Answer', 'text': text}})
    return out


# ---------------------------------------------------------------------------- navigation
CHEV = '<svg class="emx-chev" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 3.5 5 7l4-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'
MENUS = [
    ('tint', 'Window Tint', [
        ('/window-tint', 'Window Tint & Films', 'HITEK Carbon, Ceramic IR and Ceramic Plus. Prices, specs and heat rejection.', img(8505)),
        ('/window-tint#tint-simulator', 'Tint Shade Simulator', 'Preview 5% to 70% shades on a real BMW M3 before you book.', 'media/red-bmw-m3.webp'),
        ('/ceramic-window-tint.html', 'Ceramic Window Tint', 'How ceramic film handles Texas heat, compared to carbon.', img(8605)),
    ], ('Serving <a href="/richmond-tx-window-tinting.html">Richmond</a>, <a href="/sugar-land-tx-window-tinting.html">Sugar Land</a>, <a href="/katy-tx-window-tinting.html">Katy</a> &amp; <a href="/houston-tx-window-tinting.html">Houston</a>', '/window-tint#ppf-3d', 'Tint every window in 3D &rarr;')),
    ('protect', 'Paint Protection', [
        ('/paint-protection-film', 'Paint Protection Film', 'Clear HITEK PPF: Full Front, Track and Full Body coverage.', img(1540)),
        ('/colored-ppf', 'Colored PPF', '360&deg; color configurator in gloss, satin and matte.', RENDER),
        ('/ceramic-coating', 'Ceramic Coating', 'Gloss and easier washing with a protective coating.', img(9175)),
    ], ('Also: <a href="/paint-correction">Paint correction</a>', '/paint-protection-film#ppf-3d', 'Build your coverage in 3D &rarr;')),
]
LINKS = [('/gallery', 'Gallery'), ('/about', 'About'), ('/contact', 'Contact')]


def is_cur(href, slug):
    path = href.split('#')[0]
    return path == '/' + slug or (slug == 'index' and path == '/')


def header(slug):
    items = []
    for key, label, entries, foot in MENUS:
        cur = any(is_cur(h, slug) and '#' not in h for h, *_ in entries) or (key == 'protect' and slug == 'paint-correction') \
            or (key == 'tint' and slug in ('ceramic-window-tint', 'houston-tx-window-tinting', 'richmond-tx-window-tinting', 'katy-tx-window-tinting', 'sugar-land-tx-window-tinting'))
        cards = ''.join(
            f'<a href="{h}"{" aria-current=page" if is_cur(h, slug) and "#" not in h else ""}><span class="emx-thumb" style="background-image:url(\'{"/" + thumb(t) if not t.startswith("http") else t}\')"></span><b>{n}</b><small>{d}</small></a>'
            for h, n, d, t in entries)
        items.append(
            f'<li class="has-menu"><button type="button" class="emx-drop{" is-current" if cur else ""}" aria-expanded="false" aria-controls="emx-menu-{key}">{label}{CHEV}</button>'
            f'<div class="emx-menu" id="emx-menu-{key}"><div class="emx-menu-grid">{cards}</div>'
            f'<div class="emx-menu-foot"><span>{foot[0]}</span><a href="{foot[1]}">{foot[2]}</a></div></div></li>')
    for h, n in LINKS:
        items.append(f'<li><a class="emx-link" href="{h}"{" aria-current=page" if is_cur(h, slug) else ""}>{n}</a></li>')

    m_items = [f'<li><a class="emx-mlink" href="/"{" aria-current=page" if slug == "index" else ""}>Home</a></li>']
    for key, label, entries, foot in MENUS:
        subs = ''.join(f'<li><a href="{h}"><span class="emx-thumb" style="background-image:url(\'{"/" + thumb(t) if not t.startswith("http") else t}\')"></span>{n}</a></li>' for h, n, d, t in entries)
        if key == 'protect':
            subs += f'<li><a href="/paint-correction"><span class="emx-thumb" style="background-image:url(\'{CORRECTION_IMG}\')"></span>Paint Correction</a></li>'
        m_items.append(f'<li><button type="button" class="emx-macc" aria-expanded="false" aria-controls="emx-m-{key}">{label}{CHEV}</button><div class="emx-msub" id="emx-m-{key}"><ul>{subs}</ul></div></li>')
    for h, n in LINKS:
        m_items.append(f'<li><a class="emx-mlink" href="{h}"{" aria-current=page" if is_cur(h, slug) else ""}>{n}</a></li>')

    return f'''<a class="emx-skip" href="#main">Skip to content</a>
<header class="emx-header">
<div class="emx-bar">
<a class="emx-brand" href="/" aria-label="EM Tinting home"><img src="media/em-logo-white.webp" width="594" height="400" alt="EM Tinting"></a>
<nav class="emx-nav" aria-label="Main"><ul>{''.join(items)}</ul></nav>
<div class="emx-actions"><a class="emx-phone" href="{PHONE_HREF}">{PHONE}</a><a class="emx-btn-ghost" href="/booking#book">Request a Quote</a><a class="emx-btn" href="/booking#book">Book Now</a>
<button type="button" class="emx-burger" aria-expanded="false" aria-controls="emx-mobile" aria-label="Open menu"><span></span><span></span></button></div>
</div>
</header>
<div class="emx-mobile" id="emx-mobile" aria-label="Menu">
<ul>{''.join(m_items)}</ul>
<div class="emx-mobile-cta"><a class="emx-btn" href="/booking#book">Book Now</a><a class="emx-btn-ghost" href="/booking#book">Request a Quote</a><a class="emx-btn-ghost" href="{PHONE_HREF}">Call {PHONE}</a></div>
<div class="emx-mobile-contact"><a href="{SMS}">Text us</a><a href="mailto:{EMAIL}">{EMAIL}</a><a href="{IG}" target="_blank" rel="noopener noreferrer">Instagram @em_tinting</a></div>
</div>'''


FOOTER = f'''<footer class="emx-footer">
<div class="emx-container">
<div><a class="emx-brand" href="/" aria-label="EM Tinting home"><img src="media/em-logo-white.webp" width="594" height="400" alt="EM Tinting"></a>
<p>Automotive window tint, paint protection film, ceramic coating and paint correction at our Richmond, TX shop, serving Sugar Land, Katy and Houston.</p>
<span class="emx-hitek">FILM BY <b>HITEK</b></span></div>
<div><h2>Services</h2><ul><li><a href="/window-tint">Window Tint</a></li><li><a href="/paint-protection-film">Paint Protection Film</a></li><li><a href="/colored-ppf">Colored PPF</a></li><li><a href="/ceramic-coating">Ceramic Coating</a></li><li><a href="/paint-correction">Paint Correction</a></li><li><a href="/ceramic-window-tint.html">Ceramic Window Tint</a></li></ul></div>
<div><h2>Company</h2><ul><li><a href="/about">About &amp; Warranty</a></li><li><a href="/gallery">Gallery</a></li><li><a href="/contact">Contact</a></li><li><a href="/booking#book">Book an Appointment</a></li><li><a href="/houston-tx-window-tinting.html">Window Tinting Houston, TX</a></li><li><a href="/richmond-tx-window-tinting.html">Window Tinting Richmond, TX</a></li><li><a href="/sugar-land-tx-window-tinting.html">Window Tinting Sugar Land, TX</a></li><li><a href="/katy-tx-window-tinting.html">Window Tinting Katy, TX</a></li></ul></div>
<div><h2>Visit</h2><ul><li><a href="{PHONE_HREF}">Call {PHONE}</a></li><li><a href="{SMS}">Text for a quote</a></li><li><a href="mailto:{EMAIL}">{EMAIL}</a></li><li><a href="{IG}" target="_blank" rel="noopener noreferrer">Instagram @em_tinting</a></li><li><span>Mon&ndash;Sat appointments at 6:00 PM</span></li></ul></div>
<div class="emx-footer-bottom"><span>&copy; 2026 EM Tinting &middot; Richmond, Texas</span><span>HITEK is a trademark of its respective owner.</span></div>
</div>
</footer>
<nav class="emx-dock" aria-label="Quick contact"><a href="{PHONE_HREF}">Call</a><a href="{SMS}">Text</a><a class="emx-dock-main" href="/booking#book">Book Now</a></nav>'''

BUSINESS = {
    '@type': 'AutomotiveBusiness', '@id': SITE + '/#business', 'name': 'EM Tinting', 'url': SITE + '/',
    'telephone': '+1-346-804-9135', 'email': EMAIL, 'sameAs': [IG],
    'image': SITE + '/' + img(1549, 1600), 'logo': SITE + '/media/em-logo-white.png', 'hasMap': MAPS,
    'address': {'@type': 'PostalAddress', 'addressLocality': 'Richmond', 'addressRegion': 'TX', 'addressCountry': 'US'},
    'areaServed': [{'@type': 'City', 'name': 'Houston', 'containedInPlace': {'@type': 'State', 'name': 'Texas'}},
                   {'@type': 'City', 'name': 'Richmond', 'containedInPlace': {'@type': 'State', 'name': 'Texas'}},
                   {'@type': 'City', 'name': 'Sugar Land', 'containedInPlace': {'@type': 'State', 'name': 'Texas'}},
                   {'@type': 'City', 'name': 'Katy', 'containedInPlace': {'@type': 'State', 'name': 'Texas'}}]
                  + [{'@type': 'City', 'name': n, 'containedInPlace': {'@type': 'State', 'name': 'Texas'}} for n in ('Rosenberg', 'Fulshear', 'Needville')],
    'description': 'Professional automotive window tint, paint protection film, colored PPF, ceramic coating and paint correction for Richmond, Sugar Land, Katy and Houston, Texas.',
    'priceRange': '$$',
    'hasOfferCatalog': {'@type': 'OfferCatalog', 'name': 'Window tint and paint protection', 'itemListElement': [
        {'@type': 'Offer', 'itemOffered': {'@type': 'Service', 'name': n}, 'priceSpecification': {'@type': 'PriceSpecification', 'minPrice': p, 'priceCurrency': 'USD'}}
        for n, p in [('HITEK Carbon window tint', 160), ('HITEK Ceramic IR window tint', 300), ('HITEK Ceramic Plus window tint', 450),
                     ('Full Front paint protection film', 1600), ('Track Package paint protection film', 1900), ('Full Body paint protection film', 6000)]]},
}


def service_ld(name, stype, url, desc):
    return {'@type': 'Service', 'name': name, 'serviceType': stype, 'url': url, 'description': desc,
            'provider': {'@id': SITE + '/#business'},
            'areaServed': [{'@type': 'City', 'name': n} for n in ('Richmond', 'Sugar Land', 'Katy', 'Houston')]}


def crumbs_ld(trail):
    return {'@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': SITE + h} for i, (h, n) in enumerate(trail)]}


def crumbs_html(trail):
    lis = ''.join(f'<li><a href="{h}">{n}</a></li>' if i < len(trail) - 1 else f'<li aria-current="page">{n}</li>'
                  for i, (h, n) in enumerate(trail))
    return f'<ol class="emx-crumbs">{lis}</ol>'


# early redirects so old single-page links keep working (quote links from the CRM, shared 3D builds, anchors)
REDIRECT = '''<script>(function(){var l=location,q=new URLSearchParams(l.search),h=l.hash,to=null;
if(q.get('quote')){to='/booking'+l.search+'#book'}
else if(q.get('build')){to=({c:'/paint-protection-film',o:'/colored-ppf',t:'/window-tint'}[q.get('build').charAt(0)]||'/paint-protection-film')+l.search+'#ppf-3d'}
else if(q.get('service')){to={'window-tint':'/window-tint','ppf':'/paint-protection-film','ceramic-coating':'/ceramic-coating','paint-correction':'/paint-correction'}[q.get('service')]||null}
else if(h){var m={'#book':'/booking#book','#booking':'/booking#book','#film':'/window-tint#film','#compare':'/window-tint#compare','#film-selector':'/window-tint#film-selector','#windshield-tint':'/window-tint#windshield-tint','#tint-installation':'/window-tint#tint-installation','#tint-guides':'/window-tint#tint-guides','#tint-simulator':'/window-tint#tint-simulator','#em-black-experience':'/window-tint#em-black-experience','#ppf-3d':'/paint-protection-film#ppf-3d','#ppf-showcase':'/paint-protection-film#ppf-showcase','#ppf-work':'/paint-protection-film#ppf-work','#ppf-care':'/paint-protection-film#ppf-care','#photo-preview':'/colored-ppf#photo-preview','#gallery':'/gallery','#ceramic-coating':'/ceramic-coating','#paint-correction':'/paint-correction','#local-window-tinting':'/contact'};to=m[h]||null}
if(to)l.replace(to)})();</script>'''


# ---------------------------------------------------------------------------- entrance animation (home page, once per visit)
INTRO_CSS = '''<style id="em-intro-css">
#em-intro{position:fixed;inset:0;z-index:9999;background:#000;overflow:hidden;display:grid;place-items:center;cursor:pointer;animation:ei-out .6s cubic-bezier(.7,0,.3,1) 2.05s forwards}
#em-intro .ei-hl{position:absolute;top:63%;width:clamp(70px,11vw,150px);height:clamp(70px,11vw,150px);margin:calc(clamp(70px,11vw,150px)/-2) 0 0 calc(clamp(70px,11vw,150px)/-2);border-radius:50%;opacity:0;
  background:radial-gradient(circle,#fff 0 9%,rgba(232,242,255,.95) 15%,rgba(190,215,255,.45) 32%,rgba(120,160,255,.12) 52%,transparent 70%);filter:blur(.4px);animation:ei-on 1.9s ease-out .15s forwards}
#em-intro .ei-hl.l{left:calc(50% - clamp(120px,20vw,300px))}#em-intro .ei-hl.r{left:calc(50% + clamp(120px,20vw,300px));animation-delay:.27s}
#em-intro .ei-hl::after{content:"";position:absolute;left:50%;top:50%;width:520%;height:6%;transform:translate(-50%,-50%);border-radius:50%;background:radial-gradient(closest-side,rgba(215,230,255,.85),rgba(150,185,255,.25) 55%,transparent);opacity:.8}
#em-intro .ei-streak{position:absolute;left:0;right:0;top:63%;height:2px;margin-top:-1px;background:linear-gradient(90deg,transparent,rgba(190,210,255,.0) 8%,rgba(220,232,255,.75) 50%,rgba(190,210,255,0) 92%,transparent);transform:scaleX(0);opacity:0;animation:ei-streak 1.4s cubic-bezier(.2,.8,.2,1) .55s forwards}
#em-intro .ei-glow{position:absolute;left:50%;top:63%;width:140vmax;height:60vmax;transform:translate(-50%,-50%);background:radial-gradient(closest-side,rgba(226,26,34,.18),transparent 70%);opacity:0;animation:ei-fade 1.2s ease .8s forwards}
#em-intro .ei-logo{position:relative;width:clamp(170px,26vw,300px);margin-top:-12vh;opacity:0;filter:blur(10px);transform:scale(.96);animation:ei-logo 1s cubic-bezier(.2,.8,.2,1) .7s forwards;
  -webkit-mask:linear-gradient(100deg,#000 40%,rgba(0,0,0,.35) 50%,#000 60%) 120% 0/300% 100%;mask:linear-gradient(100deg,#000 40%,rgba(0,0,0,.35) 50%,#000 60%) 120% 0/300% 100%}
#em-intro .ei-logo img{display:block;width:100%;height:auto}
#em-intro .ei-logo::after{content:"";position:absolute;left:0;right:0;bottom:-18px;height:2px;margin:auto;width:0;background:#e21a22;box-shadow:0 0 18px #e21a22;animation:ei-line .7s cubic-bezier(.2,.8,.2,1) 1.25s forwards}
#em-intro .ei-skip{position:absolute;right:max(16px,env(safe-area-inset-right));bottom:max(18px,env(safe-area-inset-bottom));padding:8px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.04);color:#bbb;font:600 12px/1 Inter,system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;cursor:pointer}
@keyframes ei-on{0%{opacity:0;transform:scale(.6)}8%{opacity:.9}12%{opacity:.25}20%{opacity:1;transform:scale(1)}100%{opacity:1;transform:scale(1.04)}}
@keyframes ei-streak{0%{opacity:0;transform:scaleX(0)}30%{opacity:1}100%{opacity:.55;transform:scaleX(1)}}
@keyframes ei-fade{to{opacity:1}}
@keyframes ei-logo{0%{opacity:0;filter:blur(10px);transform:scale(.96);-webkit-mask-position:120% 0;mask-position:120% 0}60%{opacity:1;filter:blur(0)}100%{opacity:1;filter:blur(0);transform:scale(1);-webkit-mask-position:-20% 0;mask-position:-20% 0}}
@keyframes ei-line{to{width:62%}}
@keyframes ei-out{to{opacity:0;transform:scale(1.04);visibility:hidden}}
html.ei-on,html.ei-on body{overflow:hidden}
</style>'''
INTRO_JS = '''<script>(function(){var d=document,h=d.documentElement,k='em_intro_seen';try{if(sessionStorage.getItem(k)||matchMedia('(prefers-reduced-motion: reduce)').matches||/bot|crawl|spider|lighthouse/i.test(navigator.userAgent))return;sessionStorage.setItem(k,'1')}catch(e){return}
var el=d.createElement('div');el.id='em-intro';el.setAttribute('role','presentation');
el.innerHTML='<div class="ei-glow"></div><div class="ei-streak"></div><div class="ei-hl l"></div><div class="ei-hl r"></div><div class="ei-logo"><img src="media/em-logo-white.webp" width="594" height="400" alt=""></div><button type="button" class="ei-skip">Skip</button>';
h.classList.add('ei-on');d.body.insertBefore(el,d.body.firstChild);
var done=function(){if(!el.parentNode)return;h.classList.remove('ei-on');el.parentNode.removeChild(el)};
el.addEventListener('click',done);addEventListener('keydown',done,{once:true});el.addEventListener('animationend',function(e){if(e.target===el)done()});setTimeout(done,3200)})();</script>'''


def page(slug, *, title, desc, body, trail=None, schema=(), legacy=False, css=(), scripts='', og_img=None,
         redirect=False, body_class='', path=None, index=True, intro=False):
    path = path if path is not None else ('/' if slug == 'index' else '/' + slug)
    url = SITE + path
    og_img = SITE + '/' + (og_img or img(1549, 1600))
    graph = [BUSINESS, {'@type': 'WebSite', '@id': SITE + '/#website', 'name': 'EM Tinting', 'url': SITE + '/', 'publisher': {'@id': SITE + '/#business'}},
             {'@type': 'WebPage', '@id': url + '#webpage', 'url': url, 'name': html.unescape(title), 'description': desc, 'inLanguage': 'en-US',
              'isPartOf': {'@id': SITE + '/#website'}, 'about': {'@id': SITE + '/#business'},
              **({'primaryImageOfPage': {'@type': 'ImageObject', 'url': og_img}} if og_img else {})}]
    if trail:
        graph.append(crumbs_ld(trail))
    graph += list(schema)
    ld = json.dumps({'@context': 'https://schema.org', '@graph': graph}, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    head_legacy = ''
    if legacy:
        links = ''.join(f'<link rel="stylesheet" href="{h}">' for h in LEGACY_CSS_LINKS)
        head_legacy = f'{LEGACY_HEAD_TOP}\n{NO_CARTOON}\n{RETIRED}\n{links}\n<link rel="stylesheet" href="em-site-legacy.css?v={V}">\n'
    extra_css = ''.join(f'<link rel="stylesheet" href="{h}">' for h in css)
    return f'''<!doctype html>
<html lang="en" class="emx-no-js">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{title}</title>
<meta name="description" content="{html.escape(desc)}">
{'<link rel="canonical" href="' + url + '">' if index else ''}
<meta name="robots" content="{'index,follow,max-image-preview:large' if index else 'noindex'}">
<meta name="theme-color" content="#050506">
<meta property="og:type" content="website">
<meta property="og:site_name" content="EM Tinting">
<meta property="og:title" content="{html.escape(title)}">
<meta property="og:description" content="{html.escape(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{og_img}">
<meta property="og:locale" content="en_US">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="{og_img}">
{REDIRECT if redirect else ''}
{'<base href="/">' if slug == '404' else ''}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap">
{head_legacy}{extra_css}
<link rel="stylesheet" href="em-site.css?v={V}">
{INTRO_CSS if intro else ""}
<script>window.EM_TRACK={TRACK_JSON}</script>
<script src="em-track.js?v={V}" defer></script>
{ASSIST_HEAD}
<script type="application/ld+json">{ld}</script>
</head>
<body class="emx emx-page-{slug}{(' ' + body_class) if body_class else ''}">
{INTRO_JS if intro else ""}
{header(slug)}
<main id="main">
{body}
</main>
{FOOTER}
{scripts}
<script src="em-site.js?v={V}"></script>
</body>
</html>
'''


def phero(trail, eyebrow, h1, lead, media=None, actions=None, pills=None, pos='center', compact=False, alt=None):
    m = f'<div class="emx-phero-media">{pic(media, alt, HERO_SIZES, pos, eager=True)}</div>' if media else ''
    acts = actions if actions is not None else '<a class="emx-btn emx-btn-lg" href="/booking#book">Book Now</a><a class="emx-btn-ghost emx-btn-lg" href="/booking#book">Request a Quote</a>'
    pl = ('<nav class="emx-pills" aria-label="On this page">' + ''.join(f'<a href="{h}">{n}</a>' for h, n in pills) + '</nav>') if pills else ''
    return f'''<section class="emx-phero{' has-media' if media else ''}{' is-compact' if compact else ''}">{m}<div class="emx-container">
{crumbs_html(trail)}
<p class="emx-eyebrow">{eyebrow}</p>
<h1 class="emx-h1">{h1}</h1>
<p class="emx-lead">{lead}</p>
<div class="emx-hero-actions">{acts}</div>{pl}
</div></section>'''


def cta(h2='Ready when <em>you</em> are.', lead='Tell us your vehicle and what you want done. We&rsquo;ll recommend the right film and confirm pricing and availability.'):
    return f'''<section class="emx-cta"><div class="emx-container" data-reveal>
<p class="emx-eyebrow" style="justify-content:center">Request a quote</p>
<h2 class="emx-h2">{h2}</h2>
<p class="emx-lead">{lead}</p>
<div class="emx-hero-actions"><a class="emx-btn emx-btn-lg" href="/booking#book">Book Now</a><a class="emx-btn-ghost emx-btn-lg" href="{PHONE_HREF}">Call {PHONE}</a><a class="emx-btn-ghost emx-btn-lg" href="{SMS}">Text us</a></div>
</div></section>'''


LOCAL = f'''<section class="emx-section"><div class="emx-container"><div class="emx-head-row" data-reveal><div><p class="emx-eyebrow">Local window tinting</p><h2 class="emx-h2">Richmond, Sugar Land, Katy &amp; Houston</h2></div>
<p class="emx-lead">HITEK carbon and <a href="/ceramic-window-tint.html">ceramic window tint</a>, windshield film and paint protection film, installed at our Richmond, TX shop.</p></div>
<div class="emx-grid-2">
<a class="emx-tile emx-contact-card" href="/richmond-tx-window-tinting.html" data-reveal><span>Richmond, TX</span><b>Window tinting in Richmond &rarr;</b></a>
<a class="emx-tile emx-contact-card" href="/sugar-land-tx-window-tinting.html" data-reveal data-reveal-delay="1"><span>Sugar Land, TX</span><b>Window tinting in Sugar Land &rarr;</b></a>
<a class="emx-tile emx-contact-card" href="/katy-tx-window-tinting.html" data-reveal data-reveal-delay="2"><span>Katy, TX</span><b>Window tinting in Katy &rarr;</b></a>
<a class="emx-tile emx-contact-card" href="/houston-tx-window-tinting.html" data-reveal data-reveal-delay="3"><span>Houston, TX</span><b>Window tinting in Houston &rarr;</b></a>
</div></div></section>'''

S_SIM = f'<script src="em-tint-simulator.js?v={V}" defer></script>'
S_3D = f'<script src="em-ppf-3d-boot.js?v={V}" defer></script>'
S_PP = f'<script src="em-photo-preview.js?v={V}" defer></script>'
C_SIM = f'em-tint-simulator.css?v={V}'
C_3D = f'em-ppf-3d.css?v={V}'
C_PP = f'em-photo-preview.css?v={V}'

pages = {}

# ---------------------------------------------------------------------------- home
SERVICE_CARDS = [
    ('/window-tint', 'Window Tint', 'From $160', 'HITEK carbon and ceramic films for heat, glare, UV and privacy, with a shade on every window.', img(8505, 1600), 'is-wide', 'center 60%'),
    ('/paint-protection-film', 'Paint Protection Film', 'From $1,600', 'Clear HITEK PPF against rock chips, road debris and light scratches.', img(1540, 1600), 'is-wide', 'center 55%'),
    ('/colored-ppf', 'Colored PPF', '360&deg; configurator', 'Change the color in gloss, satin or matte while protecting the paint underneath.', RENDER, '', 'center'),
    ('/ceramic-coating', 'Ceramic Coating', 'By quote', 'Deeper gloss and easier washing with a coating that helps water bead off.', img(9175, 1600), '', 'center 65%'),
    ('/paint-correction', 'Paint Correction', 'By quote', 'Machine polishing to reduce swirls, light scratches and haze.', CORRECTION_IMG, '', 'center'),
]
cards = ''.join(
    f'''<a class="emx-card {cls}" href="{h}" data-reveal data-reveal-delay="{i % 3}"><span class="emx-card-img">{pic(im, '', '(min-width: 900px) 50vw, 100vw', pos)}</span>
<span class="emx-card-tag">{tag}</span><h3>{n}</h3><p>{d}</p><span class="emx-card-go">Explore <i aria-hidden="true">&rarr;</i></span></a>'''
    for i, (h, n, tag, d, im, cls, pos) in enumerate(SERVICE_CARDS))

home_body = f'''<section class="emx-hero">
<div class="emx-hero-media">{pic(img(1549, 1600), sizes=HERO_SIZES, eager=True)}</div>
<div class="emx-hero-inner">
<p class="emx-eyebrow">Houston &amp; Richmond, Texas</p>
<h1 class="emx-h1">Precision film.<br><em>Flawless</em> finish.</h1>
<p class="emx-lead">EM Tinting installs HITEK window tint and paint protection film with the care your car deserves. Design it in 3D, see your price, and book online.</p>
<div class="emx-hero-actions"><a class="emx-btn emx-btn-lg" href="/booking#book">Book Now</a><a class="emx-btn-ghost emx-btn-lg" href="/booking#book">Request a Quote</a></div>
<div class="emx-hero-meta"><span><i></i>HITEK window film &amp; PPF</span><span><i></i>Lifetime tint warranty available</span><span><i></i>Appointments Mon&ndash;Sat</span></div>
</div><span class="emx-scroll-cue" aria-hidden="true"></span>
</section>
<div class="emx-container"><div class="emx-stats" data-reveal>
<div><b>Heat rejection</b><span>HITEK Ceramic Plus rejects up to 90% of infrared heat.</span></div>
<div><b>UV protection</b><span>Up to 99% UV rejection on every film we install.</span></div>
<div><b>Paint protection</b><span>Clear and colored PPF against chips and road debris.</span></div>
<div><b>Local</b><span>Richmond shop serving Sugar Land, Katy and Houston.</span></div>
</div></div>
<section class="emx-section"><div class="emx-container">
<div class="emx-head-row" data-reveal><div><p class="emx-eyebrow">Services</p><h2 class="emx-h2">What we <em>do</em>.</h2></div>
<p class="emx-lead">Every service has its own page with packages, starting prices and interactive previews.</p></div>
<div class="emx-cards">{cards}</div>
</div></section>
<section class="emx-section"><div class="emx-container"><div class="emx-band">
<div class="emx-band-media" data-reveal>{pic(RENDER, sizes='(min-width: 900px) 50vw, 100vw')}</div>
<div data-reveal data-reveal-delay="1"><p class="emx-eyebrow">3D configurator</p><h2 class="emx-h2">Build it. <em>See it.</em> Book it.</h2>
<p class="emx-lead">Spin a real 3D vehicle, choose clear PPF coverage or color PPF, and set a different tint shade on every window. Compare heat rejection, see your starting price and send the build straight to booking.</p>
<ul><li>Clear PPF coverage: Full Front, Track, Full Body</li><li>Color PPF in gloss, satin and matte</li><li>Nine individually tinted windows with a heat comparison</li><li>Try it on a photo of your own car</li></ul>
<div class="emx-hero-actions"><a class="emx-btn" href="/paint-protection-film#ppf-3d">Open the configurator</a><a class="emx-btn-ghost" href="/window-tint#tint-simulator">Tint simulator</a></div></div>
</div></div></section>
<section class="emx-section" id="reviews"><div class="emx-container">
<div class="emx-head-row" data-reveal><div><p class="emx-eyebrow">Reviews</p><h2 class="emx-h2">Driven by <em>our customers</em>.</h2></div>
<p class="emx-lead">Read what Houston and Richmond drivers say about EM Tinting, or share your own experience.</p></div>
<div class="emx-reviews" data-emx-reviews="media/reviews.json" hidden style="margin-bottom:14px"></div>
<div class="emx-review-cta" data-reveal><div><div class="emx-stars" aria-hidden="true">&#9733;&#9733;&#9733;&#9733;&#9733;</div><h3>Had your car done with us?</h3><p>Your review helps other drivers find quality tint and PPF work. It takes less than a minute on Google.</p></div>
<div class="emx-hero-actions"><a class="emx-btn" href="{GREVIEW}" target="_blank" rel="noopener noreferrer">Leave a Google review</a><a class="emx-btn-ghost" href="{IG}" target="_blank" rel="noopener noreferrer">See our Instagram</a></div></div>
</div></section>
<section class="emx-section"><div class="emx-container">
<div class="emx-head-row" data-reveal><div><p class="emx-eyebrow">Recent work</p><h2 class="emx-h2">From the <em>shop</em>.</h2></div><a class="emx-link-arrow" href="/gallery">View the gallery &rarr;</a></div>
<div class="emx-strip">
<a href="/gallery" data-reveal><figure>{pic(img(1539), sizes="(min-width: 900px) 33vw, 100vw", w=800, h=1067)}<figcaption><span>BMW M<small>Paint protection film</small></span></figcaption></figure></a>
<a href="/gallery" data-reveal data-reveal-delay="1"><figure>{pic(img(8605), sizes="(min-width: 900px) 33vw, 100vw", w=800, h=1067)}<figcaption><span>Chevrolet Silverado<small>Window tint</small></span></figcaption></figure></a>
<a href="/gallery" data-reveal data-reveal-delay="2"><figure>{pic(img(8505), sizes="(min-width: 900px) 33vw, 100vw", w=800, h=1067)}<figcaption><span>Ford F-150<small>Window tint</small></span></figcaption></figure></a>
</div></div></section>
{LOCAL}
{cta('Your car. <em>Protected.</em>')}'''

pages['index'] = page('index', redirect=True, intro=True,
    title='Window Tint &amp; PPF in Richmond &amp; Houston, TX | EM Tinting',
    desc='HITEK window tint, ceramic tint, paint protection film and ceramic coating in Richmond, TX, serving Sugar Land, Katy and Houston. See prices and book online.',
    body=home_body, og_img=img(1549, 1600))

# ---------------------------------------------------------------------------- window tint
tint_faq = faq_items(FILM_MORE)
# HITEK published figures at the 5% shade (hitekfilms.com product pages, checked Dec 2026)
TINT_FILMS = [
    dict(key='carbon', tier='Carbon', name='HITEK Carbon IR', short='Carbon IR', book='HITEK Carbon', price=160, dollars=1, ir=62, tser=61, uv=99,
         shades=[5, 15, 20, 35, 40, 50], tags=['Carbon nanoparticle', 'Non-metal &middot; signal friendly', 'Neutral black tone'],
         best='A clean, dark look and real privacy at our lowest starting price. A big step up from factory glass.'),
    dict(key='ceramic-ir', tier='Ceramic', name='HITEK Ceramic IR', short='Ceramic IR', book='HITEK Ceramic IR', price=300, dollars=2, ir=75, tser=65, uv=99, popular=True,
         shades=[5, 15, 20, 35, 40, 50, 70], tags=['IR-rejecting ceramic layer', 'Neutral tone', 'Strong IR at every shade'],
         best='Daily drivers who sit in Houston traffic or park outside. A noticeably cooler cabin without going darker.'),
    dict(key='ceramic-plus', tier='Premium ceramic', name='HITEK Ceramic Plus', short='Ceramic Plus', book='HITEK Ceramic Plus', price=450, dollars=3, ir=90, tser=69, uv=99,
         shades=[5, 20, 35, 50], tags=['Nano-ceramic', '90% IR at every shade', 'Color-stable finish'],
         best='Maximum comfort: long commutes, direct sun, kids and pets in the back, or a lighter shade that still blocks the heat.'),
]


def tint_card(f):
    dollars = '$' * f['dollars'] + '<u>' + '$' * (3 - f['dollars']) + '</u>'
    shades = ''.join(f'<li style="--a:{(100 - v) / 100 * 0.92:.2f}">{v}%</li>' for v in f['shades'])
    tags = ''.join(f'<li>{t}</li>' for t in f['tags'])
    hidden = '' if f.get('popular') else ' hidden'
    bar = lambda label, v, cls='': (f'<div class="tcx-stat"><p>{label} <b>Up to {v}%</b></p>'
                                    f'<div class="tcx-bar{cls}"><i style="--v:{v}%"></i></div></div>')
    return (f'<article class="tcx-card" role="tabpanel" id="tcx-{f["key"]}" aria-labelledby="tcx-tab-{f["key"]}"{hidden}>'
            f'<div class="tcx-top"><h3>{f["name"]}</h3><p class="tcx-price"><i aria-label="Price tier {f["dollars"]} of 3">{dollars}</i>From ${f["price"]}</p></div>'
            f'<div class="tcx-grid"><div>'
            + bar('Infrared (heat) rejection', f['ir']) + bar('Total solar energy rejected', f['tser']) + bar('UV rejection', f['uv'], ' is-grey')
            + f'<p class="tcx-label">Shades available &middot; darkest to lightest</p><ul class="tcx-shades">{shades}</ul>'
            f'</div><div><ul class="tcx-tags">{tags}</ul>'
            f'<p class="tcx-best"><b>Best for:</b> {f["best"]}</p>'
            f'<div class="tcx-cta"><a class="emx-btn" href="/booking#book" data-request-film="{f["book"]}" data-request-note="{f["name"]} window tint">Book {f["short"]}</a>'
            f'<a class="emx-btn-ghost" href="#tint-simulator">Preview shades</a></div>'
            f'<p class="tcx-warranty">Professionally installed &middot; ask about our lifetime warranty</p>'
            f'</div></div></article>')


def tint_tab(f):
    on = bool(f.get('popular'))
    pop = '<span class="tcx-pop"><span class="tcx-pop-long">Most </span>popular</span>' if on else ''
    return (f'<button type="button" class="tcx-tab" role="tab" id="tcx-tab-{f["key"]}" aria-controls="tcx-{f["key"]}" '
            f'aria-selected="{str(on).lower()}" tabindex="{0 if on else -1}">{pop}<small>{f["tier"]}</small><b>{f["short"]}</b><span>From ${f["price"]}</span></button>')


TINT_COMPARE = f'''<section id="film" class="emx-section tcx" aria-labelledby="tcx-title"><div class="emx-container" id="tint-compare">
<span id="compare"></span><span id="film-selector"></span>
<div class="tcx-head" data-reveal><p class="emx-eyebrow">HITEK window films</p><h2 class="emx-h2" id="tcx-title">Compare our <em>window tint</em> films.</h2>
<p>Three films, one simple choice. Pick the heat protection you want, then choose a shade for each window when you book.</p></div>
<div class="tcx-tabs" role="tablist" aria-label="Window tint films">{"".join(tint_tab(f) for f in TINT_FILMS)}</div>
<div class="tcx-panels">{"".join(tint_card(f) for f in TINT_FILMS)}</div>
<p class="tcx-note">Figures are HITEK&rsquo;s published ratings at the 5% shade. Lighter shades reject less total heat; ask us for the numbers at your shade. Prices are starting prices and vary by vehicle and coverage.</p>
<div class="tcx-extra">
<article id="windshield-tint"><h3>Windshield &amp; sun strip</h3><p>Clear UV film across the whole windshield, or a darker strip along the top. Quoted for your vehicle.</p><a class="emx-btn-ghost" href="/booking#book" data-service-quote="Window Tint" data-request-note="Windshield tint / sun strip">Request a windshield quote</a></article>
<article><h3>Old tint removal</h3><p>Bubbling, purple or peeling film? We remove it and clean the glass before the new film goes on.</p><a class="emx-btn-ghost" href="/booking#book" data-service-quote="Window Tint" data-request-note="Tint removal and replacement">Request removal + new tint</a></article>
</div></div></section>'''

TINT_FAQ_HTML = ''.join(f'<details><summary>{q}</summary><div>{a.strip()}</div></details>'
                        for q, a in re.findall(r'<summary>(.*?)</summary>([\s\S]*?)</details>', FILM_MORE))
tint_body = phero([('/', 'Home'), ('/window-tint', 'Window Tint')], 'Window tint &middot; Richmond &amp; Houston, TX',
    'Window tint, <em>engineered</em> for Texas heat.',
    'HITEK Carbon IR from $160, Ceramic IR from $300 and Ceramic Plus from $450. Professionally installed.',
    media=img(8505, 1600), pos='center 62%', compact=True,
    pills=[('/window-tint#film', 'Compare films'), ('/window-tint#tint-simulator', 'Shade simulator'), ('/window-tint#ppf-3d', '3D view'),
           ('/window-tint#tint-guides', 'Tint law &amp; FAQ')]) + f'''
{TINT_COMPARE}
{TINT_SIM}
{configurator('tint', 'Window tint &middot; 3D configurator', 'Every window. <em>Your shade.</em>', 'Set a shade on each window of a real 3D vehicle, compare Carbon, Ceramic IR and Ceramic Plus, and see your starting price.')}
<section id="tint-guides" class="emx-section tcx"><div class="emx-container" style="max-width:860px"><span id="tint-installation"></span>
<div class="tcx-head" data-reveal><p class="emx-eyebrow">Questions</p><h2 class="emx-h2">Tint law &amp; <em>FAQ</em></h2></div>
<div class="tcx-faq">{TINT_FAQ_HTML}</div></div></section>
{LOCAL}
{cta('Pick your film. <em>We&rsquo;ll do the rest.</em>')}'''
pages['window-tint'] = page('window-tint', legacy=True, css=[C_SIM, C_3D, f'em-tint-compare.css?v={V}'],
    title='Car Window Tinting in Richmond &amp; Houston, TX | EM Tinting',
    desc='Car window tinting in Richmond and Houston, TX: HITEK Carbon from $160, Ceramic IR from $300, Ceramic Plus from $450. Compare films and preview shades.',
    trail=[('/', 'Home'), ('/window-tint', 'Window Tint')], og_img=img(8505, 1600), body=tint_body,
    schema=[service_ld('Automotive window tinting', 'Window tinting', SITE + '/window-tint', 'HITEK Carbon, Ceramic IR and Ceramic Plus window film installation for cars, trucks and SUVs.'),
            {'@type': 'FAQPage', 'mainEntity': tint_faq}],
    scripts=f'<script src="em-tint-compare.js?v={V}" defer></script>\n{S_SIM}\n{S_3D}')

# ---------------------------------------------------------------------------- paint protection film
def price_tile(name, price, text, note, delay, pkg):
    p = f'<span class="emx-price">From ${price:,} <small>starting price</small></span>' if price else '<span class="emx-price">By quote <small>vehicle specific</small></span>'
    return (f'<article class="emx-tile" data-reveal data-reveal-delay="{delay}"><span class="emx-num">{note}</span><h3>{name}</h3><p>{text}</p>{p}'
            f'<p style="margin-top:18px;display:flex;flex-wrap:wrap;gap:8px"><a class="emx-btn" href="/booking#book" data-service-quote="Paint Protection Film (PPF)" data-request-note="PPF {name}">Request {name}</a><a class="emx-btn-ghost" href="#ppf-cinema" data-cinema-pkg="{pkg}">Watch it go on</a></p></article>')


CINEMA = f'''<section id="ppf-cinema" aria-labelledby="ppfc-title" hidden data-config="media/ppf-3d/cinema-car.json" data-bundle="em-ppf-cinema.js?v={V}" data-start="full">
<div class="ppfc-head"><div><p class="emx-eyebrow">HiTEK PPF &middot; Installation film</p><h2 class="emx-h2" id="ppfc-title">Watch the film <em>go on</em>.</h2></div>
<p class="emx-lead">Pick a package and watch clear HiTEK film float into place, conform to every curve of the bodywork and disappear. Replay any package as often as you like.</p></div>
<div class="ppfc-wrap">
<div class="ppfc-stage" data-state="loading">
<div class="ppfc-view" role="img" aria-label="Animated 3D demonstration: clear paint protection film is applied panel by panel to a red Porsche 911 GT3 in a dark studio"></div>
<div class="ppfc-loading"><span class="ppfc-status">Preparing the studio</span><span class="ppfc-progress"><i></i></span></div>
<div class="ppfc-hud"><div class="ppfc-brand"><span class="ppfc-rec" aria-hidden="true"></span><b>HiTEK</b> PPF</div>
<div class="ppfc-title"><span class="ppfc-pkg">Full Front</span><span class="ppfc-cap" aria-live="polite">HiTEK clear film, ready to install</span></div>
<div class="ppfc-track"><div class="ppfc-chapters"></div></div></div>
<div class="ppfc-ctrl"><button type="button" class="ppfc-play is-paused" aria-pressed="true" aria-label="Play demonstration"></button><button type="button" class="ppfc-replay">Replay</button></div>
<div class="ppfc-end" hidden><p class="ppfc-end-k">Installation complete</p><p class="ppfc-end-name">Full Front &middot; protected</p><p class="ppfc-end-blurb"></p><p class="ppfc-end-price"></p>
<div class="ppfc-end-actions"><button type="button" class="ppfc-book">Book Full Front</button><button type="button" class="ppfc-end-replay">Replay</button></div></div>
</div>
<div class="ppfc-tabs" role="tablist" aria-label="Choose a PPF package to watch">
<button type="button" role="tab" data-pkg="partial" aria-selected="false"><b>Partial Front</b><small>By quote</small></button>
<button type="button" role="tab" data-pkg="full" aria-selected="true"><b>Full Front</b><small>From $1,600</small></button>
<button type="button" role="tab" data-pkg="track" aria-selected="false"><b>Track Package</b><small>From $1,900</small></button>
<button type="button" role="tab" data-pkg="body" aria-selected="false"><b>Full Body</b><small>From $6,000</small></button>
</div></div>
<p class="ppfc-note">Real-time 3D demonstration. Clear film is highlighted during installation; once installed, HiTEK PPF is virtually invisible. Exact coverage is confirmed for your vehicle at quote time. 3D model: <a href="https://sketchfab.com/3d-models/porsche-911-gt3-78d5c47ab2554c2592b7e499179a0792" target="_blank" rel="noopener noreferrer">&ldquo;Porsche 911 GT3&rdquo;</a> by ChevroletSS, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>, re-lit with an animated film layer by EM Tinting. Porsche and 911 GT3 are trademarks of Porsche AG; EM Tinting is not affiliated with Porsche.</p>
</section>'''
ppf_faq = faq_items(PPF_SHOW)
ppf_body = phero([('/', 'Home'), ('/paint-protection-film', 'Paint Protection Film')], 'HITEK paint protection film',
    'Invisible armor <em>for your paint</em>.',
    'Clear PPF helps protect your finish from rock chips, road debris and light surface scratches. Choose your coverage, watch it go on in 3D, and book.',
    media=img(1540, 1600), pos='center 55%',
    pills=[('/paint-protection-film#packages', 'Packages'), ('/paint-protection-film#ppf-cinema', 'Installation film'), ('/paint-protection-film#ppf-3d', '3D coverage'), ('/paint-protection-film#ppf-work', 'Our work'),
           ('/paint-protection-film#ppf-care', 'Care &amp; FAQ'), ('/colored-ppf', 'Colored PPF')]) + f'''
<section class="emx-section" id="packages"><div class="emx-container">
<div class="emx-head-row" data-reveal><div><p class="emx-eyebrow">Coverage packages</p><h2 class="emx-h2">Choose your <em>coverage</em>.</h2></div>
<p class="emx-lead">Starting prices for clear HITEK PPF. Your exact price depends on the vehicle and is confirmed at quote time.</p></div>
<div class="emx-grid-2" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr))">
{price_tile('Partial Front', 0, 'Bumper plus the leading part of the hood and fenders. A film edge may be visible where coverage ends.', '01', 0, 'partial')}
{price_tile('Full Front', 1600, 'The entire hood, full front fenders, front bumper and mirrors.', '02 &middot; Most chosen', 1, 'full')}
{price_tile('Track Package', 1900, 'Full Front plus rocker panels and other high-impact areas.', '03', 2, 'track')}
{price_tile('Full Body', 6000, 'Every painted panel wrapped in clear HITEK PPF.', '04', 3, 'body')}
</div></div></section>
{CINEMA}
{configurator('coverage', 'PPF &middot; 3D configurator', 'Coverage, <em>in 3D.</em>', 'Spin the car and watch the clear HITEK film go on for each package. Switch to color PPF in gloss, satin or matte, add window tint, and send the finished build straight to booking.')}
{PPF_SHOW}
<section class="emx-section"><div class="emx-container"><div class="emx-band">
<div class="emx-band-media" style="background-image:url('{RENDER}')" data-reveal role="img" aria-label="Vehicle in color paint protection film, rendered in the EM Tinting 3D configurator"></div>
<div data-reveal data-reveal-delay="1"><p class="emx-eyebrow">Colored PPF</p><h2 class="emx-h2">Protection, <em>in color</em>.</h2>
<p class="emx-lead">Color PPF changes the look of your car while protecting the paint underneath. Explore colors and finishes in our 360&deg; configurator.</p>
<div class="emx-hero-actions"><a class="emx-btn" href="/colored-ppf">Explore colored PPF</a></div></div></div></div></section>
{cta('Protect it <em>before</em> the first chip.')}'''
pages['paint-protection-film'] = page('paint-protection-film', legacy=True, css=[C_3D, f'em-ppf-cinema.css?v={V}'],
    title='Paint Protection Film in Richmond &amp; Houston, TX | EM Tinting',
    desc='HITEK clear paint protection film in Richmond and Houston, TX: Full Front from $1,600, Track Package from $1,900, Full Body from $6,000. See coverage in 3D.',
    trail=[('/', 'Home'), ('/paint-protection-film', 'Paint Protection Film')], og_img=img(1540, 1600), body=ppf_body,
    schema=[service_ld('Paint protection film installation', 'Paint protection film', SITE + '/paint-protection-film', 'Clear HITEK paint protection film: Partial Front, Full Front, Track Package and Full Body coverage.'),
            {'@type': 'FAQPage', 'mainEntity': ppf_faq},
            {'@type': 'VideoObject', 'name': 'HiTEK PPF installation demonstration', 'description': 'Real-time 3D demonstration of clear paint protection film being applied for Partial Front, Full Front, Track Package and Full Body coverage.', 'thumbnailUrl': SITE + '/' + RENDER, 'uploadDate': '2026-12-03', 'embedUrl': SITE + '/paint-protection-film#ppf-cinema'}],
    scripts=S_3D + f'\n<script src="em-ppf-cinema-boot.js?v={V}" defer></script>')

# ---------------------------------------------------------------------------- colored PPF
color_body = phero([('/', 'Home'), ('/paint-protection-film', 'Paint Protection Film'), ('/colored-ppf', 'Colored PPF')], 'Colored PPF &middot; 360&deg; configurator',
    'A new color. <em>Same</em> protection.',
    'Color paint protection film changes the look of your car while protecting the original paint underneath. Choose a color and finish, then spin the car to see it from every angle.',
    media=RENDER, pills=[('/colored-ppf#ppf-3d', '360&deg; configurator'), ('/colored-ppf#finishes', 'Gloss, satin &amp; matte'), ('/colored-ppf#photo-preview', 'Try it on your car')]) + f'''
{configurator('color', 'Colored PPF &middot; 360&deg; configurator', 'Pick a color. <em>Spin it.</em>', 'Choose a color PPF and a gloss, satin or matte finish, then drag to rotate the car with real-time reflections. Combine it with a coverage package and window tint, and send the build to booking.')}
<section class="emx-section" id="finishes"><div class="emx-container">
<div class="emx-head-row" data-reveal><div><p class="emx-eyebrow">Finishes</p><h2 class="emx-h2">Gloss, satin <em>or matte</em>.</h2></div>
<p class="emx-lead">Color examples are illustrative. Ask us for the current HITEK color range for your vehicle.</p></div>
<div class="emx-grid-3">
<article class="emx-tile" data-reveal><span class="emx-num">GLOSS</span><h3>Deep, wet shine</h3><p>A high-gloss color finish with crisp reflections, like fresh paint.</p></article>
<article class="emx-tile" data-reveal data-reveal-delay="1"><span class="emx-num">SATIN</span><h3>Soft, modern sheen</h3><p>A low-sheen finish between gloss and matte that highlights body lines.</p></article>
<article class="emx-tile" data-reveal data-reveal-delay="2"><span class="emx-num">MATTE</span><h3>Flat and understated</h3><p>A non-reflective finish for a bold, stealthy look.</p></article>
</div>
<p class="emx-lead" style="max-width:none;margin-top:26px;font-size:15px">Colored PPF is quoted per vehicle and coverage. Want clear film instead? See <a class="emx-link-arrow" href="/paint-protection-film">clear PPF packages &rarr;</a></p>
</div></section>
{PHOTO}
{cta('Make it <em>yours</em>.')}'''
pages['colored-ppf'] = page('colored-ppf', legacy=True, css=[C_3D, C_PP],
    title='Colored PPF &amp; Color Change Film in Richmond, TX | EM Tinting',
    desc='Color-change paint protection film in gloss, satin and matte for Richmond, Sugar Land, Katy and Houston. Preview colors on a 3D car or a photo of yours.',
    trail=[('/', 'Home'), ('/paint-protection-film', 'Paint Protection Film'), ('/colored-ppf', 'Colored PPF')], og_img=RENDER, body=color_body,
    schema=[service_ld('Colored paint protection film', 'Color paint protection film', SITE + '/colored-ppf', 'Color-change paint protection film in gloss, satin and matte finishes, quoted per vehicle.')],
    scripts=f'{S_3D}\n{S_PP}')

# ---------------------------------------------------------------------------- ceramic coating / paint correction
def svc_page(slug, sec, name, h1, lead, media, pos, desc, title, stype, sdesc, extra='', schema=(), scripts=''):
    body = phero([('/', 'Home'), ('/' + slug, name)], 'Paint care', h1, lead, media=media, pos=pos) + f'\n{extra}\n{sec}\n{cta()}'
    return page(slug, legacy=True, title=title, desc=desc, body=body, trail=[('/', 'Home'), ('/' + slug, name)], og_img=media if not media.startswith('http') else None,
                schema=[service_ld(name, stype, SITE + '/' + slug, sdesc), *schema], scripts=scripts)


# shop video: 40-year-old white paint machine polished (vertical, muted autoplay while on screen)
PC_VIDEO, PC_POSTER = 'media/paint-correction-polish.mp4', 'media/web/paint-correction-polish-poster.webp'
PC_VIDEO_HTML = f'''<section class="emx-section" id="correction-video"><div class="emx-container"><div class="emx-vband">
<div class="emx-vframe" data-reveal><video src="{PC_VIDEO}" poster="{PC_POSTER}" width="720" height="1280" muted loop playsinline controls preload="metadata"
 aria-label="Machine polishing 40-year-old white paint at EM Tinting"></video></div>
<div data-reveal data-reveal-delay="1"><p class="emx-eyebrow">From our shop</p><h2 class="emx-h2">40-year-old paint, <em>brought back.</em></h2>
<p class="emx-lead">Old single-stage paint goes chalky and dull as the top layer oxidizes. Watch a machine polish cut through that haze and bring the gloss back on this white sedan.</p>
<ul class="emx-vlist"><li><b>Inspect</b><span>We check the paint first, then choose the pads and polish for its condition.</span></li>
<li><b>Polish</b><span>Machine polishing removes oxidation, swirls and light scratches.</span></li>
<li><b>Protect</b><span>Finish with <a href="/ceramic-coating">ceramic coating</a> or <a href="/paint-protection-film">PPF</a> to keep the gloss.</span></li></ul>
<p style="margin-top:22px;display:flex;flex-wrap:wrap;gap:10px"><a class="emx-btn" href="/booking#book" data-service-quote="Paint Correction" data-request-note="Paint correction (saw the polishing video)">Request a paint correction quote</a></p></div>
</div></div></section>
<script>(function(){{var v=document.querySelector('#correction-video video');if(!v||!('IntersectionObserver' in window)||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
new IntersectionObserver(function(e){{e.forEach(function(x){{if(x.isIntersecting){{var p=v.play();if(p&&p.catch)p.catch(function(){{}})}}else v.pause()}})}},{{threshold:.4}}).observe(v)}})();</script>'''
PC_VIDEO_LD = {'@type': 'VideoObject', 'name': 'Paint correction on 40-year-old white paint', 'description': 'Machine polishing removes oxidation and haze from 40-year-old single-stage white paint at the EM Tinting shop in Richmond, TX.',
               'thumbnailUrl': SITE + '/' + PC_POSTER, 'contentUrl': SITE + '/' + PC_VIDEO, 'uploadDate': '2026-12-09', 'duration': 'PT17S'}


pages['ceramic-coating'] = svc_page('ceramic-coating', CERAMIC, 'Ceramic Coating', 'Ceramic <em>coating</em>.',
    'A glossier finish and easier washing with a coating that helps water bead and roll off.', img(9175, 1600), 'center 65%',
    'Ceramic coating in Richmond and Houston, TX. We prep the paint and apply a protective coating for deeper gloss and easier washing. Request a quote online.',
    'Ceramic Coating in Richmond &amp; Houston, TX | EM Tinting', 'Ceramic coating', 'Paint preparation and ceramic coating application, quoted per vehicle.')
pages['paint-correction'] = svc_page('paint-correction', CORRECTION, 'Paint Correction', 'Paint <em>correction</em>.',
    'Machine polishing to reduce swirl marks, light scratches and haze, and bring back the clarity and gloss of your paint.', CORRECTION_IMG, 'center',
    'Paint correction in Richmond and Houston, TX. Machine polishing to reduce swirl marks, light scratches and haze. Request a quote from EM Tinting.',
    'Paint Correction in Richmond &amp; Houston, TX | EM Tinting', 'Paint correction', 'Machine polishing to reduce swirls, light scratches and haze, quoted after inspection.', extra=PC_VIDEO_HTML, schema=[PC_VIDEO_LD])

# ---------------------------------------------------------------------------- gallery
GAL = [
    ('1549', 'ppf', 'BMW M', 'Paint protection film installation in the shop'),
    ('1540', 'ppf', 'BMW M', 'Front-end PPF installation'),
    ('1539', 'ppf', 'BMW M', 'Precision paint protection work'),
    ('8505', 'tint', 'Ford F-150', 'Window tint'),
    ('8605', 'tint', 'Chevrolet Silverado', 'Window tint'),
    ('9175', 'tint', 'Tesla Model Y', 'Finished delivery'),
]
gal = ''.join(
    f'<a href="media/web/img_{n}-1600.webp" data-tags="{t}" data-caption="{v} &middot; {c}" data-reveal data-reveal-delay="{i % 3}"><figure>{pic(img(n), f"Black {v} &ndash; {c.lower()} by EM Tinting", "(min-width: 900px) 33vw, 50vw", w=800, h=1067)}<figcaption><span>{v}<small>{c}</small></span></figcaption></figure></a>'
    for i, (n, t, v, c) in enumerate(GAL))
gallery_body = phero([('/', 'Home'), ('/gallery', 'Gallery')], 'Our work', 'Recent <em>work</em>.',
    'Photos from the EM Tinting shop. Follow us on Instagram for the latest installs.', media=img(1539, 1600), pos='center 40%',
    actions=f'<a class="emx-btn emx-btn-lg" href="/booking#book">Book Now</a><a class="emx-btn-ghost emx-btn-lg" href="{IG}" target="_blank" rel="noopener noreferrer">Instagram @em_tinting</a>') + f'''
<section class="emx-section"><div class="emx-container">
<div class="emx-filters" role="group" aria-label="Filter photos"><button type="button" data-filter="all" aria-pressed="true">All work</button><button type="button" data-filter="tint" aria-pressed="false">Window tint</button><button type="button" data-filter="ppf" aria-pressed="false">Paint protection film</button></div>
<div class="emx-gallery">{gal}</div>
<p class="emx-lead" style="max-width:none;margin-top:26px;font-size:14px">Photos supplied by EM Tinting. See <a class="emx-link-arrow" href="{IG}" target="_blank" rel="noopener noreferrer">our Instagram</a> for more recent work.</p>
</div></section>
{cta('Want yours <em>next</em>?')}'''
pages['gallery'] = page('gallery', title='Window Tint &amp; PPF Gallery | EM Tinting, Richmond, TX',
    desc='Recent window tint and paint protection film work from the EM Tinting shop in Richmond, TX: Ford F-150, Chevrolet Silverado, Tesla Model Y and BMW M.',
    trail=[('/', 'Home'), ('/gallery', 'Gallery')], og_img=img(1539, 1600), body=gallery_body,
    schema=[{'@type': 'ImageGallery', 'name': 'EM Tinting recent work', 'image': [SITE + '/' + img(n, 1600) for n, *_ in GAL]}])

# ---------------------------------------------------------------------------- about
about_body = phero([('/', 'Home'), ('/about', 'About')], 'About EM Tinting', 'Detail-obsessed. <em>Locally</em> owned.',
    'EM Tinting is an automotive film studio serving Houston and Richmond, Texas: window tint, paint protection film, colored PPF, ceramic coating and paint correction, installed by appointment.',
    media=img(1549, 1600), pos='center 30%') + f'''
<section class="emx-section"><div class="emx-container">
<div class="emx-head-row" data-reveal><div><p class="emx-eyebrow">How we work</p><h2 class="emx-h2">Quality <em>standards</em>.</h2></div>
<p class="emx-lead">Every job follows the same process, whether it&rsquo;s a set of side windows or a full-body wrap in PPF.</p></div>
<div class="emx-grid-3">
<article class="emx-tile" data-reveal><span class="emx-num">01 / CONSULT</span><h3>The right film for you</h3><p>We review your vehicle, which windows or panels you want covered, the condition of the glass and paint, and what matters most to you: privacy, heat, appearance or protection.</p></article>
<article class="emx-tile" data-reveal data-reveal-delay="1"><span class="emx-num">02 / PREPARE</span><h3>Clean, inspected surfaces</h3><p>Glass and panels are cleaned and inspected before any film goes on. Existing damage is assessed first, because film follows the surface underneath.</p></article>
<article class="emx-tile" data-reveal data-reveal-delay="2"><span class="emx-num">03 / INSTALL &amp; REVIEW</span><h3>Precision fit, checked edges</h3><p>Film is fitted and installed with attention to edges and coverage. We review the finish with you and explain curing, washing and aftercare.</p></article>
</div></div></section>
<section class="emx-section" id="warranty"><div class="emx-container">
<div class="emx-head-row" data-reveal><div><p class="emx-eyebrow">Warranty</p><h2 class="emx-h2">Backed after <em>you drive away</em>.</h2></div></div>
<div class="emx-grid-2">
<article class="emx-tile" data-reveal><h3>Window tint</h3><p>Ask about the lifetime warranty against bubbling, peeling and fading. We review warranty coverage for your film at your appointment.</p><p style="margin-top:14px"><a href="/window-tint#tint-installation">What to expect at your tint appointment &rarr;</a></p></article>
<article class="emx-tile" data-reveal data-reveal-delay="1"><h3>Paint protection film</h3><p>We explain washing, curing and the warranty for the specific film quoted, so you know exactly what&rsquo;s covered.</p><p style="margin-top:14px"><a href="/paint-protection-film#ppf-care">PPF installation &amp; care &rarr;</a></p></article>
</div></div></section>
<section class="emx-section"><div class="emx-container"><div class="emx-band">
<div class="emx-band-media" data-reveal>{pic(img(1540, 1600), sizes='(min-width: 900px) 50vw, 100vw', pos='center 55%')}</div>
<div data-reveal data-reveal-delay="1"><p class="emx-eyebrow">Films</p><h2 class="emx-h2">Film by <em>HITEK</em>.</h2>
<p class="emx-lead">We install HITEK window films (Carbon, Ceramic IR and Ceramic Plus) and HITEK paint protection film. Performance varies by product, shade and glass; ask us for the applicable HITEK specifications.</p>
<ul><li>Appointments Monday through Saturday at 6:00 PM</li><li>Serving Houston and Richmond, Texas</li><li>Quotes confirmed for your exact vehicle</li></ul>
<div class="emx-hero-actions"><a class="emx-btn" href="/booking#book">Book Now</a><a class="emx-btn-ghost" href="/contact">Contact us</a></div></div></div></div></section>
{cta()}'''
pages['about'] = page('about', title='About EM Tinting | Window Tint &amp; PPF Shop in Richmond, TX',
    desc='About EM Tinting: HITEK window tint and paint protection film installers serving Richmond and Houston, TX. Our installation standards and warranty coverage.',
    trail=[('/', 'Home'), ('/about', 'About')], body=about_body,
    schema=[{'@type': 'AboutPage', 'name': 'About EM Tinting', 'url': SITE + '/about', 'about': {'@id': SITE + '/#business'}}])

# ---------------------------------------------------------------------------- contact
contact_body = phero([('/', 'Home'), ('/contact', 'Contact')], 'Contact', 'Let&rsquo;s <em>talk</em> about your car.',
    'Call, text or email for a quote, or book your appointment online. Include your vehicle year, make and model for the fastest estimate.',
    actions=f'<a class="emx-btn emx-btn-lg" href="/booking#book">Book Online</a><a class="emx-btn-ghost emx-btn-lg" href="{PHONE_HREF}">Call {PHONE}</a>') + f'''
<section class="emx-section"><div class="emx-container">
<div class="emx-grid-2" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))">
<a class="emx-tile emx-contact-card" href="{PHONE_HREF}" data-reveal><span>Call</span><b>{PHONE}</b><span>Talk to us about your vehicle</span></a>
<a class="emx-tile emx-contact-card" href="{SMS}" data-reveal data-reveal-delay="1"><span>Text</span><b>{PHONE}</b><span>Send photos and get a quote</span></a>
<a class="emx-tile emx-contact-card" href="mailto:{EMAIL}?subject=EM%20Tinting%20Quote%20Request" data-reveal data-reveal-delay="2"><span>Email</span><b>{EMAIL}</b><span>We&rsquo;ll reply with options</span></a>
<a class="emx-tile emx-contact-card" href="{IG}" target="_blank" rel="noopener noreferrer" data-reveal data-reveal-delay="3"><span>Instagram</span><b>@em_tinting</b><span>See our latest work</span></a>
</div></div></section>
<section class="emx-section" id="location"><div class="emx-container"><div class="emx-band" style="align-items:start">
<iframe class="emx-map" title="Map: EM Tinting, Richmond, Texas" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://www.google.com/maps?q=EM+Tinting+Richmond+Texas&amp;output=embed"></iframe>
<div data-reveal><p class="emx-eyebrow">Hours &amp; location</p><h2 class="emx-h2">Visit the <em>shop</em>.</h2>
<p class="emx-lead">Shop appointments for drivers throughout Houston and Richmond, Texas. Your appointment is confirmed after we review your request.</p>
<dl class="emx-hours" style="margin-top:26px"><div><dt>Monday &ndash; Saturday</dt><dd>6:00 PM appointments</dd></div><div><dt>Sunday</dt><dd>Closed</dd></div><div><dt>Service area</dt><dd>Richmond, Sugar Land, Katy, Houston &amp; Fort Bend County</dd></div></dl>
<div class="emx-hero-actions"><a class="emx-btn" href="{MAPS}" target="_blank" rel="noopener noreferrer">Get directions</a><a class="emx-btn-ghost" href="/booking#book">Book Now</a></div></div>
</div></div></section>
{LOCAL}'''
pages['contact'] = page('contact', title='Contact EM Tinting | Window Tint &amp; PPF in Richmond, TX',
    desc='Contact EM Tinting in Richmond, TX: call or text 346-804-9135 or email emtinting@yahoo.com. Appointments Monday to Saturday for Houston and Richmond drivers.',
    trail=[('/', 'Home'), ('/contact', 'Contact')], body=contact_body,
    schema=[{'@type': 'ContactPage', 'name': 'Contact EM Tinting', 'url': SITE + '/contact', 'about': {'@id': SITE + '/#business'}}])

# ---------------------------------------------------------------------------- booking (the existing booking system, unchanged)
LEGACY_SCRIPTS = between('<script src="script.js', '<script src="em-vehicle-selectors.js?v=20261112-simple3"></script>')
# the film lab is shown on /window-tint instead of above the booking form
LEGACY_SCRIPTS = re.sub(r'<script src="em-black-edition\.js[^"]*"></script>\n?', '', LEGACY_SCRIPTS)
# booking-attempt-rpc.js now carries referral codes (?ref=); new version so browsers fetch it
LEGACY_SCRIPTS = LEGACY_SCRIPTS.replace('booking-attempt-rpc.js?v=canonical-hours-20261111-1', f'booking-attempt-rpc.js?v={V}')
booking_body = phero([('/', 'Home'), ('/booking', 'Booking')], 'Book an appointment', 'Request a quote <em>&amp;</em> book.',
    'Choose your service, vehicle and preferred date. We review every request and confirm pricing and your appointment.',
    actions=f'<a class="emx-btn-ghost" href="{PHONE_HREF}">Call {PHONE}</a><a class="emx-btn-ghost" href="{SMS}">Text for a quote</a>', compact=True) + f'''
{BOOKING_SECTION}
{FAQ_SECTION}'''
pages['booking'] = page('booking', legacy=True, body_class='emx-legacy-booking',
    title='Book Window Tint or PPF Online | EM Tinting, Richmond, TX',
    desc='Book window tint, paint protection film, ceramic coating or paint correction at EM Tinting in Richmond, TX. Pick your service and date and we’ll confirm.',
    trail=[('/', 'Home'), ('/booking', 'Booking')], body=booking_body,
    schema=[{'@type': 'FAQPage', 'mainEntity': faq_items(FAQ_SECTION)},
            {'@type': 'ReserveAction', 'target': SITE + '/booking', 'name': 'Book an appointment', 'provider': {'@id': SITE + '/#business'}}],
    scripts=BOOKING_SCRIPT + '\n' + LEGACY_SCRIPTS)

# ---------------------------------------------------------------------------- 404 (also sends /page/ and old paths to the right place)
nf_body = f'''<section class="emx-phero" style="min-height:60vh"><div class="emx-container">
<p class="emx-eyebrow">404</p><h1 class="emx-h1">This page <em>isn&rsquo;t</em> here.</h1>
<p class="emx-lead">The link may be old or mistyped. Try one of these:</p>
<nav class="emx-pills" aria-label="Pages"><a href="/">Home</a><a href="/window-tint">Window Tint</a><a href="/paint-protection-film">Paint Protection Film</a><a href="/colored-ppf">Colored PPF</a><a href="/gallery">Gallery</a><a href="/contact">Contact</a><a href="/booking#book">Book Now</a></nav>
</div></section>
<script>(function(){{var p=location.pathname.replace(/\\/+$/,'').replace(/\\.html$/,'').toLowerCase(),k=['window-tint','paint-protection-film','colored-ppf','gallery','about','contact','booking','ceramic-coating','paint-correction'],a={{'/ppf':'/paint-protection-film','/tint':'/window-tint','/book':'/booking','/color-ppf':'/colored-ppf','/coloured-ppf':'/colored-ppf','/index':'/'}};
var t=k.indexOf(p.slice(1))>-1&&p+'.html'!==location.pathname?p:a[p];if(t&&t!==location.pathname)location.replace(t+location.search+location.hash)}})();</script>'''
pages['404'] = page('404', title='Page not found | EM Tinting', desc='The page you were looking for could not be found.', body=nf_body, index=False, path='/404')


# ---------------------------------------------------------------------------- local SEO pages: same content, new shell
def wrap_local(fname):
    src = (ROOT / 'tools/site/legacy' / fname).read_text() if (ROOT / 'tools/site/legacy' / fname).exists() else (ROOT / fname).read_text()
    (ROOT / 'tools/site/legacy' / fname).write_text(src)
    title = re.search(r'<title>(.*?)</title>', src).group(1)
    desc = re.search(r'<meta name="description" content="(.*?)">', src).group(1)
    ld = json.loads(re.search(r'<script type="application/ld\+json">(.*?)</script>', src).group(1))
    ld.pop('@context', None); ld['provider'] = {'@id': SITE + '/#business'}
    hero = re.search(r'<div class="hero">([\s\S]*?)</div>', src).group(1)
    h1 = re.search(r'<h1>(.*?)</h1>', hero).group(1)
    intro = re.search(r'<p class="intro">(.*?)</p>', hero).group(1)
    panels = re.findall(r'<section class="panel(?: links)?">([\s\S]*?)</section>', src)
    prose = ''.join(f'<div data-reveal>{p}</div>' for p in panels)
    prose = prose.replace('href="/#book"', 'href="/booking#book"').replace('<a href="/">EM Tinting homepage</a>', '<a href="/">EM Tinting homepage</a> &middot; <a href="/window-tint">Window tint packages</a>')
    prose = re.sub(r'(<h2>Explore Our Window Tint Services</h2>)([\s\S]*)', lambda m: m.group(1) + '<p>' + m.group(2).replace('</a><a', '</a> &middot; <a') + '</p>', prose)
    prose = prose.replace('EM Tinting serves Houston and Richmond, Texas.', 'EM Tinting serves Richmond, Sugar Land, Katy and Houston, Texas, with appointments at our Richmond shop.')
    prose = prose.replace('<a href="/houston-tx-window-tinting.html">Houston window tinting</a>', '<a href="/houston-tx-window-tinting.html">Houston window tinting</a> &middot; <a href="/sugar-land-tx-window-tinting.html">Sugar Land window tinting</a> &middot; <a href="/katy-tx-window-tinting.html">Katy window tinting</a>')
    slug = fname[:-5]
    name = h1
    body = phero([('/', 'Home'), ('/window-tint', 'Window Tint'), ('/' + fname, name)], 'EM Tinting &middot; Houston &amp; Richmond, TX', h1, intro,
                 media=img(8605 if 'houston' in slug else 8505 if 'richmond' in slug else 9175, 1600), pos='center 60%',
                 actions=f'<a class="emx-btn emx-btn-lg" href="/booking#book">Request a Quote</a><a class="emx-btn-ghost emx-btn-lg" href="{PHONE_HREF}">Call {PHONE}</a>') + \
        f'<section class="emx-section"><div class="emx-container"><div class="emx-prose">{prose}</div></div></section>\n{cta()}'
    return page(slug, title=title, desc=html.unescape(desc), body=body, path='/' + fname,
                trail=[('/', 'Home'), ('/window-tint', 'Window Tint'), ('/' + fname, html.unescape(name))], schema=[ld])


# Richmond, Houston and ceramic tint now have their own generated content below (wrap_local is kept only for reference).

# ---------------------------------------------------------------------------- instant quote section
def quote_section(service='', h2='Your price in <em>30 seconds.</em>', lead='Choose a service and your vehicle to see your starting price instantly. Send it to yourself, or book a time right away.'):
    return f'''<section id="quote" class="emx-section eq-wrap" aria-labelledby="eq-title"><div class="emx-container">
<div class="tcx-head" data-reveal><p class="emx-eyebrow">Instant quote</p><h2 class="emx-h2" id="eq-title">{h2}</h2><p>{lead}</p></div>
<div id="em-quote" data-service="{service}"><noscript><p><a class="emx-btn" href="/booking#book">Request a quote</a></p></noscript></div>
</div></section>'''


QUOTE_ON = {'index': '', 'window-tint': 'tint', 'paint-protection-film': 'ppf', 'colored-ppf': 'color', 'ceramic-coating': 'coating',
            'paint-correction': 'correction', 'contact': '', 'houston-tx-window-tinting': 'tint', 'richmond-tx-window-tinting': 'tint',
            'katy-tx-window-tinting': 'tint', 'sugar-land-tx-window-tinting': 'tint', 'ceramic-window-tint': 'tint'}


def add_quote(slug, text):
    if slug not in QUOTE_ON:
        return text
    sec = quote_section(QUOTE_ON[slug])
    i = text.rfind('<section class="emx-cta">')
    text = text[:i] + sec + '\n' + text[i:] if i > -1 else text.replace('</main>', sec + '\n</main>', 1)
    text = text.replace(f'<link rel="stylesheet" href="em-site.css?v={V}">', f'<link rel="stylesheet" href="em-quote.css?v={V}">\n<link rel="stylesheet" href="em-site.css?v={V}">', 1)
    return text.replace(f'<script src="em-site.js?v={V}"></script>', f'<script src="em-site.js?v={V}"></script>\n<script src="em-quote.js?v={V}" defer></script>', 1)


# ---------------------------------------------------------------------------- city pages (one per city, each with its own content)
# Shared facts (prices, film specs) stay short and link to /window-tint; everything else is written for that city.
FILM_SUMMARY = ''.join(
    f'<article class="emx-tile" data-reveal data-reveal-delay="{i}"><span class="emx-num">{f["tier"]}</span><h3>{f["name"]}</h3>'
    f'<p>Up to {f["ir"]}% infrared rejection &middot; {f["uv"]}% UV</p><span class="emx-price">From ${f["price"]} <small>starting price</small></span></article>'
    for i, f in enumerate(TINT_FILMS))
OTHER_SVCS = ('<a href="/paint-protection-film">paint protection film</a>, <a href="/colored-ppf">colored PPF</a>, '
              '<a href="/ceramic-coating">ceramic coating</a> and <a href="/paint-correction">paint correction</a>')
CITIES = {
    'richmond-tx-window-tinting': dict(
        city='Richmond', media=img(8505, 1600), alt='Black Ford F-150 with window tint at EM Tinting in Richmond, TX',
        eyebrow='EM Tinting &middot; Richmond, TX',
        h1='Window tinting in <em>Richmond</em>, Texas.',
        title='Window Tinting Richmond, TX | Ceramic Tint &amp; PPF | EM Tinting',
        desc='Car window tinting, ceramic tint and paint protection film at our Richmond, TX shop. HITEK films from $160, instant online quote and booking.',
        intro='Richmond is home. Every tint, PPF and coating job we do is installed by appointment at our shop here in Richmond, so local drivers have the shortest trip of anyone.',
        blocks=[
            ('Your local tint shop', 'No dealership markup or middleman. You talk to the installer, pick your film and shade, and your vehicle stays with us in Richmond until the job is done.'),
            ('Built for Fort Bend summers', 'Open parking lots and long afternoons make the drive home the hottest part of the day. HITEK Ceramic IR and Ceramic Plus target infrared heat, the part of sunlight you feel on your skin and dashboard.'),
            ('Tint, PPF and coating in one visit', 'Many Richmond customers pair window tint with ' + OTHER_SVCS + '. Booking them together saves you a second trip.'),
        ],
        near=['Aliana', 'Harvest Green', 'Long Meadow Farms', 'Pecan Grove', 'Veranda', 'Greatwood', 'Rosenberg', 'Fulshear', 'Needville'],
        route='Our shop is in Richmond, TX, convenient to US-90A, the Grand Parkway (SH-99) and FM 359. The exact address is shared when your appointment is confirmed.',
        faq=[('How long does window tint take?', 'Most cars are done the same day. Larger SUVs, old tint removal and windshield film take longer. We give you a pick-up time when you drop off.'),
             ('Can I drive right after tinting?', 'Yes. Keep the windows rolled up for a few days while the film cures. A little haze or small water pockets in that time are normal and dry out on their own.'),
             ('Do you tint trucks and SUVs?', 'Yes. Trucks and SUVs are a big part of our work, from F-150s and Silverados to Model Ys. Pricing depends on the number of windows.')]),
    'sugar-land-tx-window-tinting': dict(
        city='Sugar Land', media=img(8605, 1600), alt='Chevrolet Silverado with ceramic window tint for a Sugar Land, TX driver',
        eyebrow='EM Tinting &middot; Serving Sugar Land, TX',
        h1='Window tinting for <em>Sugar Land</em> drivers.',
        title='Window Tinting Sugar Land, TX | Ceramic Tint &amp; PPF | EM Tinting',
        desc='Ceramic window tint and paint protection film for Sugar Land, TX drivers, installed at our nearby Richmond shop. Carbon from $160, ceramic from $300.',
        intro='Sugar Land drivers come to us for HITEK window tint, paint protection film and ceramic coating, installed at our shop just down the road in neighboring Richmond.',
        blocks=[
            ('Ceramic tint for commuter traffic', 'Stop-and-go traffic on US-59 / I-69 means long stretches with the sun on the glass. Ceramic films cut infrared heat without forcing you to go darker than you want.'),
            ('Keep a new car looking new', 'Just picked up a new vehicle? Clear paint protection film on the high-impact areas keeps chips and scuffs off the paint, and a ceramic coating makes washing easier. Ask us to combine them.'),
            ('Lighter shades, real heat control', 'Prefer a factory look? Ceramic IR is available as light as 70%, and Ceramic Plus is rated up to 90% IR rejection at every shade it comes in, so a lighter tint still blocks the heat.'),
        ],
        near=['First Colony', 'Telfair', 'Riverstone', 'Sugar Mill', 'New Territory', 'Greatwood', 'Missouri City', 'Stafford'],
        route='From Sugar Land, head southwest on US-59 / I-69 toward Richmond. Most of Sugar Land is a short drive from our shop, and we confirm the address with your appointment.',
        faq=[('Is ceramic tint worth it?', 'If you park outside or commute in daytime traffic, usually yes. At the 5% shade, Ceramic IR rejects up to 75% of infrared heat and Ceramic Plus up to 90%, compared with up to 62% for Carbon IR.'),
             ('Can I tint a leased car?', 'Usually. Check your lease agreement first; many allow window film as long as it meets Texas law.'),
             ('Do you come to Sugar Land?', 'Installs are done at our Richmond shop, where we can keep the work area clean and controlled for a better result. Sugar Land is a short drive away.')]),
    'katy-tx-window-tinting': dict(
        city='Katy', media=img(1549, 1600), alt='Tesla Model Y with window tint and paint protection film for a Katy, TX customer',
        eyebrow='EM Tinting &middot; Serving Katy, TX',
        h1='Window tinting for <em>Katy</em> drivers.',
        title='Window Tinting Katy, TX | Ceramic Tint &amp; PPF | EM Tinting',
        desc='HITEK window tint and paint protection film for Katy, TX drivers who log highway miles. Ceramic IR from $300, Full Front PPF from $1,600. Book online.',
        intro='Katy drivers put on highway miles. We help with ceramic window tint that keeps the cabin cooler on the commute, and paint protection film that stops rock chips before they reach the paint.',
        blocks=[
            ('Ceramic tint for long commutes', 'Drives on I-10 and the Grand Parkway put the sun on your side glass morning and evening. HITEK Ceramic IR rejects up to 75% of infrared heat, and Ceramic Plus up to 90%.'),
            ('Stop highway rock chips', 'Highway speed means chips on the hood, bumper and mirrors. Clear PPF absorbs those hits. Full Front coverage starts at $1,600 and the Track Package at $1,900.'),
            ('Family haulers welcome', 'Third-row SUVs and minivans have more glass to cover. Darker rear shades add privacy for passengers and help shield car seats from direct sun.'),
        ],
        near=['Cinco Ranch', 'Cross Creek Ranch', 'Firethorne', 'Grand Lakes', 'Seven Meadows', 'Fulshear', 'Brookshire'],
        route='Installs happen at our shop in Richmond, TX. From Katy, the Grand Parkway (SH-99) south is the most direct route, and we confirm the address with your appointment.',
        faq=[('How much is PPF for a commuter car?', 'Clear PPF starts at $1,600 for Full Front coverage and $1,900 for the Track Package. Full Body starts at $6,000. Your exact price depends on the vehicle.'),
             ('Will tint affect my phone or toll tag?', 'No. Our carbon and ceramic films are non-metallic, so they don&rsquo;t interfere with phone signal, GPS or toll tags.'),
             ('How dark should I go on an SUV?', 'Front side windows must meet Texas limits, but rear windows on SUVs and minivans can go darker. Many families choose a lighter front with 5% or 20% in the back.')]),
    'houston-tx-window-tinting': dict(
        city='Houston', media=img(8505, 1600), alt='Tinted pickup truck by EM Tinting for Houston-area drivers', pos='center 70%',
        eyebrow='EM Tinting &middot; Serving the Houston area',
        h1='Window tinting for <em>Houston</em> drivers.',
        title='Window Tinting Houston, TX | Ceramic Tint &amp; PPF | EM Tinting',
        desc='Ceramic window tint, windshield film and paint protection film for Houston-area drivers, installed at our Richmond, TX shop. See your price online.',
        intro='Houston heat is hard on a car and the people in it. Houston-area drivers book with us for ceramic tint, windshield film and paint protection, installed at our shop in Richmond on the southwest side of the metro.',
        blocks=[
            ('Made for Houston heat', 'Sun through the glass heats the cabin and fades the interior. Every HITEK film we install blocks up to 99% of UV, and our ceramic films are built to reject infrared heat.'),
            ('Windshield film', 'A clear UV and heat film across the full windshield keeps your view clear while cutting the heat on your arms and dash. A darker strip along the top is also available.'),
            ('An easy drive from the west side', 'From west and southwest Houston, our Richmond shop is a straightforward drive on US-59 / I-69 or the Westpark Tollway. Book online and we confirm your time by text.'),
        ],
        near=['Westchase', 'Alief', 'Mission Bend', 'Energy Corridor', 'Bellaire', 'Missouri City', 'Stafford'],
        route='Our shop is in Richmond, TX, southwest of Houston off US-59 / I-69. We share the exact address when your appointment is confirmed.',
        faq=[('Why drive from Houston to Richmond?', 'You work with one installer from start to finish, get HITEK films at published starting prices and can book online, without a dealership markup.'),
             ('Is windshield tint legal in Texas?', 'A clear UV or heat-rejection film across the windshield is commonly installed, and a tinted strip along the top is allowed within placement limits. We go over the options for your vehicle before installing.'),
             ('Do you remove old tint?', 'Yes. Purple, bubbling or peeling film is removed and the glass is cleaned before new film goes on. Ask for removal when you book.')]),
}


def city_page(slug, c):
    fname = slug + '.html'
    trail = [('/', 'Home'), ('/window-tint', 'Window Tint'), ('/' + fname, f'Window Tinting in {c["city"]}, TX')]
    blocks = ''.join(f'<article class="emx-tile" data-reveal data-reveal-delay="{i}"><h3>{h}</h3><p>{p}</p></article>' for i, (h, p) in enumerate(c['blocks']))
    faq = c['faq']
    faq_html = ''.join(f'<details><summary>{q}</summary><div>{a}</div></details>' for q, a in faq)
    near = ''.join(f'<li>{n}</li>' for n in c['near'])
    others = ' &middot; '.join(f'<a href="/{s}.html">{CITIES[s]["city"]}</a>' for s in CITIES if s != slug)
    body = phero(trail, c['eyebrow'], c['h1'], c['intro'], media=c['media'], alt=c['alt'], pos=c.get('pos', 'center 60%'), compact=True,
                 actions=f'<a class="emx-btn emx-btn-lg" href="#quote">Get my instant quote</a><a class="emx-btn-ghost emx-btn-lg" href="{PHONE_HREF}">Call {PHONE}</a>') + f'''
<section class="emx-section"><div class="emx-container"><div class="emx-grid-3">{blocks}</div></div></section>
<section class="emx-section"><div class="emx-container"><div class="emx-head-row" data-reveal><div><p class="emx-eyebrow">HITEK films</p><h2 class="emx-h2">Three films, <em>clear prices.</em></h2></div>
<p class="emx-lead">HITEK&rsquo;s published ratings at the 5% shade. <a href="/window-tint#film">Compare every film and shade</a> or <a href="/window-tint#tint-simulator">preview shades on a car</a>.</p></div>
<div class="emx-grid-3">{FILM_SUMMARY}</div></div></section>
<section class="emx-section"><div class="emx-container" style="max-width:860px" data-reveal><p class="emx-eyebrow">Getting here</p><h2 class="emx-h2">From {c["city"]} to <em>our shop.</em></h2>
<p class="emx-lead">{c["route"]} <a href="{MAPS}" target="_blank" rel="noopener noreferrer">Open in Google Maps</a>.</p>
<p style="margin-top:18px;color:var(--emx-mute)">Customers often come from nearby communities like:</p><ul class="emx-near">{near}</ul></div></section>
<section class="emx-section tcx"><div class="emx-container" style="max-width:860px">
<div class="tcx-head" data-reveal><p class="emx-eyebrow">{c["city"]} questions</p><h2 class="emx-h2">Before you <em>book</em></h2></div>
<div class="tcx-faq">{faq_html}</div>
<p style="margin-top:22px;color:var(--emx-mute)">Texas tint limits and more answers: <a href="/window-tint#tint-guides">tint law &amp; FAQ</a> &middot; <a href="/ceramic-window-tint.html">ceramic vs carbon tint</a>. Also serving {others}.</p>
</div></section>
{cta(f'Tint in {c["city"]}? <em>Let&rsquo;s book it.</em>')}'''
    ld = service_ld(f'Window tinting in {c["city"]}, Texas', 'Automotive window tinting', SITE + '/' + fname, html.unescape(c['desc']))
    ld['areaServed'] = [{'@type': 'City', 'name': c['city'], 'containedInPlace': {'@type': 'State', 'name': 'Texas'}}]
    ld_faq = {'@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': html.unescape(re.sub('<[^>]+>', '', a))}} for q, a in faq]}
    return page(slug, title=c['title'], desc=html.unescape(c['desc']), body=body, path='/' + fname, trail=trail, schema=[ld, ld_faq], og_img=c['media'], css=[f'em-tint-compare.css?v={V}'])


for slug, c in CITIES.items():
    pages[slug] = city_page(slug, c)


# ---------------------------------------------------------------------------- ceramic window tint (dedicated guide)
def _row(label, key, fmt):
    cells = ''.join(('<td class="is-hl">' if f['key'] != 'carbon' else '<td>') + fmt(f[key]) + '</td>' for f in TINT_FILMS)
    return f'<tr><th scope="row">{label}</th>{cells}</tr>'


CER_TABLE = ('<div class="emx-table-wrap" data-reveal><table class="emx-table"><caption class="emx-sr">HITEK window film comparison at the 5% shade</caption><thead><tr><th scope="col">At the 5% shade</th>'
             + ''.join(f'<th scope="col">{f["name"]}</th>' for f in TINT_FILMS) + '</tr></thead><tbody>'
             + _row('Film type', 'tier', str) + _row('Infrared (heat) rejection', 'ir', lambda v: f'Up to {v}%')
             + _row('Total solar energy rejected', 'tser', lambda v: f'Up to {v}%') + _row('UV rejection', 'uv', lambda v: f'{v}%')
             + _row('Shades', 'shades', lambda v: ', '.join(f'{x}%' for x in v)) + _row('Starting price', 'price', lambda v: f'${v}')
             + '</tbody></table></div>')
CER_FAQ = [('Is ceramic tint darker than regular tint?', 'No. Darkness (visible light transmission) is chosen separately from the film type. Ceramic film rejects heat through its ceramic layer, so a lighter ceramic shade can feel cooler than a darker carbon one.'),
           ('What is the difference between Ceramic IR and Ceramic Plus?', 'Both are ceramic films. Ceramic IR is rated up to 75% infrared rejection and comes as light as 70%. Ceramic Plus is HITEK&rsquo;s nano-ceramic film, rated up to 90% infrared rejection at every shade it comes in.'),
           ('Does ceramic tint interfere with my phone or GPS?', 'No. Ceramic and carbon films are non-metallic, so phone signal, GPS, Bluetooth and toll tags work normally.'),
           ('Will ceramic tint turn purple?', 'Ceramic film is built to stay color-stable; the purple, bubbling tint you see on older cars is usually cheap dyed film. Ask us about the warranty for the film you choose.'),
           ('Is ceramic tint legal in Texas?', 'Yes, as long as the shade meets Texas limits: front side windows must let at least 25% of visible light through, film and glass combined. See our <a href="/window-tint#tint-guides">tint law guide</a>.')]
cer_trail = [('/', 'Home'), ('/window-tint', 'Window Tint'), ('/ceramic-window-tint.html', 'Ceramic Window Tint')]
CER_TILES = [('Heat is infrared', 'Most of the heat you feel through a window is infrared light. Ceramic particles in the film reflect and absorb it, so the cabin and the seats stay cooler.'),
             ('Shade is your choice', 'How dark the glass looks is a separate choice from how much heat the film blocks. With ceramic you can choose a lighter, legal shade and still get strong heat control.'),
             ('No signal problems', 'Unlike older metallic films, ceramic and carbon films contain no metal, so they don&rsquo;t interfere with your phone, GPS, radio or toll tag.')]
cer_tiles = ''.join(f'<article class="emx-tile" data-reveal data-reveal-delay="{i}"><h3>{h}</h3><p>{p}</p></article>' for i, (h, p) in enumerate(CER_TILES))
cer_faq_html = ''.join(f'<details><summary>{q}</summary><div>{a}</div></details>' for q, a in CER_FAQ)
cer_cities = ' &middot; '.join(f'<a href="/{s}.html">{CITIES[s]["city"]}</a>' for s in CITIES)
cer_body = phero(cer_trail, 'Ceramic window tint &middot; Richmond &amp; Houston, TX', 'Ceramic window tint, <em>explained.</em>',
    'Ceramic film blocks the infrared heat you feel through the glass without needing a darker shade. Compare HITEK Ceramic IR and Ceramic Plus with Carbon IR, then see your price.',
    media=img(8605, 1600), alt='Chevrolet Silverado with HITEK ceramic window tint by EM Tinting', pos='center 60%', compact=True,
    actions=f'<a class="emx-btn emx-btn-lg" href="#quote">Get my instant quote</a><a class="emx-btn-ghost emx-btn-lg" href="/window-tint#tint-simulator">Preview shades</a>') + f'''
<section class="emx-section"><div class="emx-container"><div class="emx-grid-3">{cer_tiles}</div></div></section>
<section class="emx-section"><div class="emx-container"><div class="emx-head-row" data-reveal><div><p class="emx-eyebrow">Side by side</p><h2 class="emx-h2">Ceramic vs <em>carbon</em> tint.</h2></div>
<p class="emx-lead">HITEK&rsquo;s published ratings at the 5% shade. Lighter shades reject less total heat; ask us for the numbers at your shade.</p></div>{CER_TABLE}</div></section>
<section class="emx-section"><div class="emx-container"><div class="emx-grid-2">
<article class="emx-tile" data-reveal><span class="emx-num">From $300</span><h3>Choose Ceramic IR if&hellip;</h3><p>You want a noticeably cooler daily driver at a mid-range price, or a light shade (as light as 70%) with real infrared rejection.</p><p style="margin-top:16px"><a class="emx-btn" href="/booking#book" data-request-film="HITEK Ceramic IR" data-request-note="HITEK Ceramic IR window tint">Book Ceramic IR</a></p></article>
<article class="emx-tile" data-reveal data-reveal-delay="1"><span class="emx-num">From $450</span><h3>Choose Ceramic Plus if&hellip;</h3><p>You park in direct sun, drive long distances or carry kids and pets in the back, and want the highest heat rejection we offer at any shade.</p><p style="margin-top:16px"><a class="emx-btn" href="/booking#book" data-request-film="HITEK Ceramic Plus" data-request-note="HITEK Ceramic Plus window tint">Book Ceramic Plus</a></p></article>
</div></div></section>
<section class="emx-section tcx"><div class="emx-container" style="max-width:860px">
<div class="tcx-head" data-reveal><p class="emx-eyebrow">Ceramic tint questions</p><h2 class="emx-h2">Ceramic tint <em>FAQ</em></h2></div>
<div class="tcx-faq">{cer_faq_html}</div>
<p style="margin-top:22px;color:var(--emx-mute)">Installed at our Richmond shop for drivers in {cer_cities}.</p>
</div></section>
{cta('Feel the <em>difference.</em>')}'''
pages['ceramic-window-tint'] = page('ceramic-window-tint', path='/ceramic-window-tint.html', css=[f'em-tint-compare.css?v={V}'], trail=cer_trail, body=cer_body, og_img=img(8605, 1600),
    title='Ceramic Window Tint in Richmond &amp; Houston, TX | EM Tinting',
    desc='Ceramic vs carbon window tint compared: HITEK Ceramic IR from $300 and Ceramic Plus from $450, installed in Richmond, TX for Houston-area drivers.',
    schema=[service_ld('Ceramic window tint', 'Window tinting', SITE + '/ceramic-window-tint.html', 'HITEK Ceramic IR and Ceramic Plus window film installation.'),
            {'@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': html.unescape(re.sub('<[^>]+>', '', a))}} for q, a in CER_FAQ]}])

def web_photos(text):
    """Legacy sections still point at the original camera JPEGs (several MB each): serve the responsive WebP set instead."""
    def sub(m):
        v = variants(m.group(1))
        if not v:
            return m.group(0)
        src = next((u for w, u in v if w == 800), v[0][1])
        return f'<img src="{src}" srcset="{", ".join(f"{u} {w}w" for w, u in v)}" sizes="(min-width: 900px) 40vw, 100vw" decoding="async"'
    return re.sub(r'<img src="(media/IMG_\d+\.jpe?g)"', sub, text)


for slug, text in pages.items():
    text = web_photos(add_quote(slug, text))
    (ROOT / f'{slug}.html').write_text(text)
    print(f'{slug}.html', len(text) // 1024, 'KB')

# ---------------------------------------------------------------------------- sitemap + robots
SM = ['/', '/window-tint', '/ceramic-window-tint.html', '/paint-protection-film', '/colored-ppf', '/ceramic-coating', '/paint-correction',
      '/gallery', '/about', '/contact', '/booking', '/richmond-tx-window-tinting.html', '/sugar-land-tx-window-tinting.html',
      '/katy-tx-window-tinting.html', '/houston-tx-window-tinting.html']
LASTMOD = '2026-12-06'


def _sm_images(path):
    f = ROOT / (('index' if path == '/' else path.strip('/').removesuffix('.html')) + '.html')
    seen = []
    for x in re.findall(r'<img [^>]*?src="(media/[^"]+)"', f.read_text()):
        if x not in seen and not x.endswith('.svg') and 'logo' not in x:
            seen.append(x)
    return ''.join(f'<image:image><image:loc>{SITE}/{x}</image:loc></image:image>' for x in seen[:10])


(ROOT / 'sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n'
    + ''.join(f'  <url><loc>{SITE}{p}</loc><lastmod>{LASTMOD}</lastmod>{_sm_images(p)}</url>\n' for p in SM) + '</urlset>\n')
# crm.html, crm-classic.html and payment-result.html carry <meta name="robots" content="noindex"> instead of a Disallow,
# so Google can crawl them and see the noindex (a blocked URL can still be indexed from links).
(ROOT / 'robots.txt').write_text('User-agent: *\nAllow: /\n# private CRM app\nDisallow: /crm-pro/\n\nSitemap: ' + SITE + '/sitemap.xml\n')
print('sitemap.xml', len(SM), 'urls')
